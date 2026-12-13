/**
 * Gemini 3.5 Transcribe — used for Vietnamese by default (see sttLanguageProviders in settings).
 *
 * Live:  Gemini Live API over WebSocket (no SDK). No speaker labels in live mode.
 *        Google limits one session to 10 minutes, so we open a fresh session every
 *        ROTATE_AFTER_MS and keep feeding audio — the user sees no break.
 * File:  generateContent on gemini-3.5-transcribe with speaker diarization.
 *        Diarization is limited to 30 min of audio; if it fails we retry without it.
 */
import WebSocket from 'ws'
import { GoogleAIFileManager, FileState } from '@google/generative-ai/server'
import type { TranscriptSegment, PartialTranscript } from '@transcript/shared'
import { config } from '../config.js'
import type { STTAdapter, SttFileOptions, SttStreamOptions } from './adapter.js'

const LIVE_URL =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
const API_URL = 'https://generativelanguage.googleapis.com/v1beta/models'

/** Google's limit is 10 min per live session; switch a bit earlier */
const ROTATE_AFTER_MS = 9 * 60 * 1000
/** How long an old session may keep sending its last results after we stop feeding it */
const OLD_SESSION_GRACE_MS = 5000
/** Stop reconnecting after this many sessions in a row fail before sending any result */
const MAX_FAILED_SESSIONS = 3
/** Google recommends ~100 ms chunks: 16 kHz × 2 bytes × 0.1 s */
const CHUNK_BYTES = 3200

/** Our 2-letter codes → BCP-47 codes Gemini expects */
const BCP47: Record<string, string> = { vi: 'vi-VN', en: 'en-US', fr: 'fr-FR', zh: 'cmn-Hans-CN', ja: 'ja-JP', ko: 'ko-KR' }

function languageCodes(code: string | undefined): string[] {
  if (!code) return []
  return [BCP47[code] ?? code]
}

interface LiveServerMessage {
  serverContent?: {
    interimInputTranscription?: { text?: string }
    inputTranscription?: { text?: string }
  }
  goAway?: unknown
  error?: { message?: string }
}

export function createGeminiTranscribeAdapter(apiKey: string, keyterms: string[] = []): STTAdapter {
  return {
    transcribeFile: (filePath, options) => transcribeFile(apiKey, filePath, options),
    streamTranscribe: (audioStream, options) => streamTranscribe(apiKey, keyterms, audioStream, options),
  }
}

// ── Live ──────────────────────────────────────────────────────────────────────

async function* streamTranscribe(
  apiKey: string,
  keyterms: string[],
  audioStream: ReadableStream<Uint8Array>,
  options?: SttStreamOptions,
): AsyncIterable<PartialTranscript> {
  const queue: PartialTranscript[] = []
  let finished = false
  let stopping = false          // audio ended: don't reconnect when sessions close
  let failedSessions = 0
  let wakeUp: (() => void) | null = null
  const signal = () => { wakeUp?.(); wakeUp = null }

  let audioSeconds = 0          // audio sent so far, used as the line start time
  let segmentStart: number | null = null

  function openSession(): WebSocket {
    const socket = new WebSocket(`${LIVE_URL}?key=${encodeURIComponent(apiKey)}`)
    socket.on('open', () => {
      socket.send(JSON.stringify({
        setup: {
          model: `models/${config.geminiTranscribeLiveModel}`,
          generationConfig: { responseModalities: ['TEXT'] },
          inputAudioTranscription: {
            languageCodes: languageCodes(options?.languageCode),
            ...(keyterms.length > 0 && { customVocabulary: keyterms }),
            // SMART drops fillers and formats numbers — easier to read and translate
            mode: 'SMART',
          },
          realtimeInputConfig: { automaticActivityDetection: { disabled: false } },
        },
      }))
      console.warn('[STT] Gemini Transcribe live session open')
    })
    socket.on('message', (raw) => {
      let msg: LiveServerMessage
      try { msg = JSON.parse(String(raw)) as LiveServerMessage } catch { return }
      failedSessions = 0
      if (msg.error) console.error('[STT] Gemini Transcribe error:', msg.error.message)
      if (msg.goAway && socket === current) rotate()
      const interim = msg.serverContent?.interimInputTranscription?.text
      const final = msg.serverContent?.inputTranscription?.text
      if (interim?.trim()) {
        segmentStart ??= audioSeconds
        queue.push({ text: interim, isFinal: false, start: segmentStart })
        signal()
      }
      if (final?.trim()) {
        queue.push({ text: final, isFinal: true, start: segmentStart ?? audioSeconds })
        segmentStart = null
        signal()
      }
    })
    socket.on('error', (err) => console.error('[STT] Gemini Transcribe socket error:', err.message))
    socket.on('close', (code, reason) => {
      console.warn('[STT] Gemini Transcribe session closed:', code, String(reason))
      // Unexpected close of the active session while audio is still coming → reconnect
      if (socket !== current || stopping) return
      failedSessions++
      if (failedSessions > MAX_FAILED_SESSIONS) {
        console.error('[STT] Gemini Transcribe keeps failing, giving up on live text')
        finished = true
        signal()
        return
      }
      current = openSession()
      sessionStartedAt = Date.now()
    })
    return socket
  }

  let current = openSession()
  let sessionStartedAt = Date.now()

  function retire(socket: WebSocket) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
    }
    setTimeout(() => socket.close(), OLD_SESSION_GRACE_MS)
  }

  function rotate() {
    const old = current
    current = openSession()
    sessionStartedAt = Date.now()
    retire(old)
  }

  function send(chunk: Uint8Array) {
    if (Date.now() - sessionStartedAt > ROTATE_AFTER_MS) rotate()
    if (current.readyState !== WebSocket.OPEN) return // dropped while (re)connecting: ~0.5 s at most
    current.send(JSON.stringify({
      realtimeInput: { audio: { data: Buffer.from(chunk).toString('base64'), mimeType: 'audio/pcm;rate=16000' } },
    }))
    audioSeconds += chunk.length / (CHUNK_BYTES * 10)
  }

  // Feed audio in ~100 ms chunks
  const reader = audioStream.getReader()
  ;(async () => {
    let pending = new Uint8Array(0)
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const merged = new Uint8Array(pending.length + value.length)
        merged.set(pending)
        merged.set(value, pending.length)
        pending = merged
        while (pending.length >= CHUNK_BYTES) {
          send(pending.subarray(0, CHUNK_BYTES))
          pending = pending.slice(CHUNK_BYTES)
        }
      }
      if (pending.length > 0) send(pending)
    } catch (err) {
      console.error('[STT] Gemini Transcribe audio pipe error:', err)
    } finally {
      stopping = true
      retire(current)
      // Let the last session deliver its final words, then end the stream
      setTimeout(() => { finished = true; signal() }, OLD_SESSION_GRACE_MS)
    }
  })()

  while (!finished || queue.length > 0) {
    if (queue.length > 0) yield queue.shift()!
    else await new Promise<void>((resolve) => { wakeUp = resolve })
  }
}

// ── File ──────────────────────────────────────────────────────────────────────

interface TranscribePart {
  text?: string
  audioTranscription?: {
    speakerLabel?: string
    words?: { word: string; startOffset?: string; endOffset?: string }[]
  }
}

const MIME: Record<string, string> = {
  webm: 'audio/webm', mp3: 'audio/mp3', wav: 'audio/wav', m4a: 'audio/m4a',
  ogg: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', mp4: 'video/mp4',
}

function seconds(offset: string | undefined): number {
  return offset ? parseFloat(offset.replace('s', '')) || 0 : 0
}

async function uploadAudio(apiKey: string, filePath: string): Promise<{ uri: string; mimeType: string; name: string }> {
  const files = new GoogleAIFileManager(apiKey)
  const ext = filePath.split('.').pop()?.toLowerCase() ?? 'webm'
  const mimeType = MIME[ext] ?? 'audio/webm'
  const up = await files.uploadFile(filePath, { mimeType, displayName: filePath.split('/').pop() ?? 'audio' })
  const deadline = Date.now() + 5 * 60_000
  while (Date.now() < deadline) {
    const f = await files.getFile(up.file.name)
    if (f.state === FileState.ACTIVE) return { uri: up.file.uri, mimeType, name: up.file.name }
    if (f.state === FileState.FAILED) throw new Error('Gemini could not process the audio file')
    await new Promise((r) => setTimeout(r, 2000))
  }
  throw new Error('Gemini file processing timed out')
}

async function requestTranscript(
  apiKey: string,
  file: { uri: string; mimeType: string },
  languageCode: string | undefined,
  diarization: boolean,
): Promise<TranscribePart[]> {
  const res = await fetch(`${API_URL}/${config.geminiTranscribeModel}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ fileData: { fileUri: file.uri, mimeType: file.mimeType } }] }],
      generationConfig: {
        audioTranscriptionConfig: {
          languageCodes: languageCodes(languageCode),
          // Speaker labels need VERBATIM mode and can't be combined with custom vocabulary
          diarization,
          mode: 'VERBATIM',
        },
      },
    }),
  })
  if (!res.ok) throw new Error(`Gemini Transcribe ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const data = (await res.json()) as { candidates?: { content?: { parts?: TranscribePart[] } }[] }
  return data.candidates?.[0]?.content?.parts ?? []
}

function partsToSegments(parts: TranscribePart[]): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []
  for (const part of parts) {
    const words = part.audioTranscription?.words ?? []
    const text = (part.text ?? words.map((w) => w.word).join(' ')).trim()
    if (!text) continue
    const label = part.audioTranscription?.speakerLabel?.replace(/^spk_/, '') ?? '1'
    const speaker = `Speaker ${label}`
    const start = seconds(words[0]?.startOffset)
    const end = seconds(words[words.length - 1]?.endOffset)
    const prev = segments[segments.length - 1]
    if (prev && prev.speaker === speaker) {
      prev.text = `${prev.text} ${text}`
      prev.end = Math.max(prev.end, end)
    } else {
      segments.push({ speaker, text, start, end })
    }
  }
  return segments
}

async function transcribeFile(apiKey: string, filePath: string, options?: SttFileOptions): Promise<TranscriptSegment[]> {
  const file = await uploadAudio(apiKey, filePath)
  try {
    try {
      return partsToSegments(await requestTranscript(apiKey, file, options?.languageCode, true))
    } catch (err) {
      // Diarization only works up to 30 min of audio — retry without speaker labels
      console.warn('[STT] Gemini Transcribe with speakers failed, retrying without:', err)
      return partsToSegments(await requestTranscript(apiKey, file, options?.languageCode, false))
    }
  } finally {
    new GoogleAIFileManager(apiKey).deleteFile(file.name).catch(() => undefined)
  }
}
