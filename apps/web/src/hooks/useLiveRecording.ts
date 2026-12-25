/**
 * Hook quản lý toàn bộ live recording flow.
 *
 * Audio strategy:
 *   - ScriptProcessorNode → raw PCM Int16 → WebSocket → AssemblyAI realtime (transcript)
 *   - MediaRecorder → WebM/Opus → WebSocket → lưu file → batch STT sau khi Stop
 */

import { useState, useRef, useCallback, useEffect } from 'react'
import { config } from '../config.js'
import type { PartialTranscript, TranscriptSegment, SessionCostSummary } from '@transcript/shared'
import { WS_RECONNECT_DELAY_MS, WS_MAX_RECONNECT_ATTEMPTS, STT_SAMPLE_RATE } from '@transcript/shared'
import { api } from '../api/client.js'
import { splitFinishedSentences } from './sentence-pieces.js'
import { openAudioStreams, stopStreams } from './audio-capture.js'
import type { AudioSource } from '@transcript/shared'

export type RecordingStatus = 'idle' | 'recording' | 'processing' | 'done' | 'error'

export interface LiveTranscriptLine {
  id: string
  speaker: string
  text: string
  isFinal: boolean
  start?: number
  translation?: string    // bản dịch (ghép từ các câu đã dịch xong)
  translating?: boolean   // đang chờ dịch
}

interface UseLiveRecordingReturn {
  status: RecordingStatus
  lines: LiveTranscriptLine[]
  sessionId: string | null
  reportId: string | null
  sessionCost: SessionCostSummary | null
  errorMessage: string | null
  audioLevel: number
  duration: number
  recordedDuration: number
  translateLang: 'en' | 'fr' | 'vi' | null
  setTranslateLang: (lang: 'en' | 'fr' | 'vi' | null) => void
  sourceLang: string | null
  setSourceLang: (lang: string | null) => void
  audioSource: AudioSource
  setAudioSource: (source: AudioSource) => void
  systemAudioLost: boolean
  /** Number of people speaking, null = let the model decide */
  speakersExpected: number | null
  setSpeakersExpected: (n: number | null) => void
  isPaused: boolean
  togglePause: () => void
  startRecording: () => Promise<void>
  stopRecording: () => void
  downloadAudio: () => void
}

/** Convert Float32 PCM samples → Int16 PCM buffer (what AssemblyAI expects) */
function float32ToInt16(float32: Float32Array): ArrayBuffer {
  const int16 = new Int16Array(float32.length)
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]!))
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return int16.buffer
}

/** Downsample from sampleRate → targetRate (simple decimation) */
function downsample(buffer: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return buffer
  const ratio = fromRate / toRate
  const newLength = Math.round(buffer.length / ratio)
  const result = new Float32Array(newLength)
  for (let i = 0; i < newLength; i++) {
    result[i] = buffer[Math.round(i * ratio)] ?? 0
  }
  return result
}

/** How many previous sentences go with each live translation as context */
const TRANSLATION_CONTEXT_SENTENCES = 2

interface UseLiveRecordingOptions {
  initialSourceLang?: string | null
  initialTranslateLang?: 'en' | 'fr' | 'vi' | null
  initialAudioSource?: AudioSource
}

export function useLiveRecording(opts: UseLiveRecordingOptions = {}): UseLiveRecordingReturn {
  const { initialSourceLang = 'en', initialTranslateLang = 'vi', initialAudioSource = 'mic' } = opts
  const [audioSource, setAudioSource] = useState<AudioSource>(initialAudioSource)
  const audioSourceRef = useRef<AudioSource>(initialAudioSource)
  function handleSetAudioSource(source: AudioSource) {
    audioSourceRef.current = source
    setAudioSource(source)
  }
  /** The computer's sound stopped being recorded in the middle of a session */
  const [systemAudioLost, setSystemAudioLost] = useState(false)
  /** Mic and/or system-audio streams, stopped when recording ends */
  const streamsRef = useRef<MediaStream[]>([])

  const [status, setStatus] = useState<RecordingStatus>('idle')
  const [lines, setLines] = useState<LiveTranscriptLine[]>([])
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [reportId, setReportId] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [audioLevel, setAudioLevel] = useState(0)
  const [duration, setDuration] = useState(0)
  const [recordedDuration, setRecordedDuration] = useState(0)
  const [sessionCost, setSessionCost] = useState<SessionCostSummary | null>(null)
  const [translateLang, setTranslateLang] = useState<'en' | 'fr' | 'vi' | null>(
    initialTranslateLang as 'en' | 'fr' | 'vi' | null,
  )
  const translateLangRef = useRef<'en' | 'fr' | 'vi' | null>(
    initialTranslateLang as 'en' | 'fr' | 'vi' | null,
  )
  const [sourceLang, setSourceLang] = useState<string | null>(initialSourceLang)
  const sourceLangRef = useRef<string | null>(initialSourceLang)

  function handleSetSourceLang(lang: string | null) {
    if (lang === sourceLangRef.current) return
    sourceLangRef.current = lang
    setSourceLang(lang)
    // Mid-session: close the line being spoken, then ask the server to restart listening
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      closeOpenLine()
      sendWS('set_language', lang)
    }
  }
  const [speakersExpected, setSpeakersExpected] = useState<number | null>(null)
  const speakersExpectedRef = useRef<number | null>(null)

  function handleSetSpeakersExpected(n: number | null) {
    speakersExpectedRef.current = n
    setSpeakersExpected(n)
  }

  // Pause: audio keeps flowing to the realtime STT as silence (keeps the session alive),
  // MediaRecorder pauses so the paused part is not in the final transcript, timer stops.
  const [isPaused, setIsPaused] = useState(false)
  const isPausedRef = useRef(false)
  const pausedTotalMsRef = useRef(0)
  const pauseStartedAtRef = useRef(0)

  /** Seconds recorded so far, not counting paused time */
  function elapsedSeconds(): number {
    const pausedNow = isPausedRef.current ? Date.now() - pauseStartedAtRef.current : 0
    return Math.floor((Date.now() - startTimeRef.current - pausedTotalMsRef.current - pausedNow) / 1000)
  }

  const localChunksRef = useRef<Blob[]>([])

  const wsRef = useRef<WebSocket | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const levelAnimRef = useRef<number | null>(null)
  const reconnectCountRef = useRef(0)
  const intentionalCloseRef = useRef(false)
  const startTimeRef = useRef(0)
  const sessionIdRef = useRef<string | null>(null)

  // Giữ ref đồng bộ với state để closure bên WS onmessage dùng được
  function handleSetTranslateLang(lang: 'en' | 'fr' | 'vi' | null) {
    translateLangRef.current = lang
    setTranslateLang(lang)
  }

  // ── Live lines, sentence by sentence ────────────────────────────────────────
  // Some providers keep one utterance open for 20+ seconds. Each finished sentence
  // becomes its own fixed line (translated once); only the sentence still being
  // spoken stays in the last, growing line.
  /** id of the line still being spoken */
  const openLineIdRef = useRef<string | null>(null)
  /** Text currently shown in the open line */
  const openTextRef = useRef('')
  /** How many sentences of the current utterance are already shown as finished lines.
   *  Counting sentences (not characters) means small word fixes in earlier sentences
   *  don't make us show those sentences twice. */
  const shownSentencesRef = useRef(0)
  const lastTextLengthRef = useRef(0)

  function newLineId(): string {
    return `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  }

  /** Last finished sentences, sent with each translation so a cut sentence keeps its meaning */
  const recentSentencesRef = useRef<string[]>([])

  function translateLine(lineId: string, text: string) {
    const context = recentSentencesRef.current.slice(-TRANSLATION_CONTEXT_SENTENCES)
    recentSentencesRef.current = [...context, text]
    const lang = translateLangRef.current
    if (!lang) return
    api.translate.segment(text, lang, context)
      .then(({ translation }) => {
        setLines((prev) => prev.map((l) => (l.id === lineId ? { ...l, translation, translating: false } : l)))
      })
      .catch((err) => {
        console.error('[TRANSLATE] ✗', err)
        setLines((prev) => prev.map((l) => (l.id === lineId ? { ...l, translating: false } : l)))
      })
  }

  /** Freeze the line still being spoken (used when the spoken language changes) */
  function closeOpenLine() {
    const openId = openLineIdRef.current
    const text = openTextRef.current.trim()
    openLineIdRef.current = null
    openTextRef.current = ''
    shownSentencesRef.current = 0
    lastTextLengthRef.current = 0
    if (!openId) return
    const translating = Boolean(text && translateLangRef.current)
    setLines((prev) => prev.map((l) => (l.id === openId ? { ...l, isFinal: true, translating } : l)))
    if (text) translateLine(openId, text)
  }

  function handlePartial(partial: PartialTranscript) {
    // Text much shorter than before = the provider started a new utterance
    if (partial.text.length < lastTextLengthRef.current / 2) shownSentencesRef.current = 0
    lastTextLengthRef.current = partial.text.length

    const all = splitFinishedSentences(partial.text, partial.isFinal)
    const finished = all.finished.slice(shownSentencesRef.current)
    const tail = all.tail
    shownSentencesRef.current = partial.isFinal ? 0 : all.finished.length
    if (partial.isFinal) lastTextLengthRef.current = 0

    const willTranslate = translateLangRef.current !== null
    const finishedLines: LiveTranscriptLine[] = finished.map((text, i) => ({
      id: newLineId(),
      speaker: partial.speaker ?? 'Speaker 1',
      text,
      isFinal: true,
      ...(i === 0 && partial.start != null && { start: partial.start }),
      ...(willTranslate && { translating: true }),
    }))

    const openId = openLineIdRef.current
    const nextOpenId = partial.isFinal || !tail ? null : (openId ?? newLineId())
    openLineIdRef.current = nextOpenId
    openTextRef.current = nextOpenId ? tail : ''

    setLines((prev) => {
      const withoutOpen = openId ? prev.filter((l) => l.id !== openId) : prev
      const openLine: LiveTranscriptLine[] = nextOpenId
        ? [{ id: nextOpenId, speaker: partial.speaker ?? 'Speaker 1', text: tail, isFinal: false }]
        : []
      return [...withoutOpen, ...finishedLines, ...openLine]
    })
    for (const line of finishedLines) translateLine(line.id, line.text)
  }

  useEffect(() => () => cleanup(), [])

  function cleanup() {
    intentionalCloseRef.current = true
    stopStreams(streamsRef.current)
    streamsRef.current = []
    scriptProcessorRef.current?.disconnect()
    mediaRecorderRef.current?.stop()
    if (audioContextRef.current?.state !== 'closed') {
      audioContextRef.current?.close().catch(() => { /* ignore */ })
    }
    wsRef.current?.close()
    if (timerRef.current) clearInterval(timerRef.current)
    if (levelAnimRef.current) cancelAnimationFrame(levelAnimRef.current)
  }

  function sendWS(type: string, data?: unknown) {
    const ws = wsRef.current
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, data }))
    }
  }

  async function connectWebSocket(attemptsLeft = 5): Promise<WebSocket> {
    const ws = await (async (): Promise<WebSocket> => {
      for (let i = attemptsLeft; i > 0; i--) {
        try {
          return await new Promise<WebSocket>((resolve, reject) => {
            const params = new URLSearchParams()
            if (sourceLangRef.current) params.set('lang', sourceLangRef.current)
            if (speakersExpectedRef.current) params.set('speakers', String(speakersExpectedRef.current))
            const query = params.toString() ? `?${params.toString()}` : ''
            const sock = new WebSocket(`${config.wsUrl}/ws/live${query}`)
            const t = setTimeout(() => reject(new Error('WebSocket timeout')), 5000)
            sock.onopen = () => { clearTimeout(t); resolve(sock) }
            sock.onerror = () => { clearTimeout(t); reject(new Error('connect failed')) }
          })
        } catch {
          if (i > 1) await new Promise((r) => setTimeout(r, 1000))
        }
      }
      throw new Error('WebSocket failed to connect')
    })()

    ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string
            sessionId?: string
            data: unknown
          }

          if (msg.type === 'partial_transcript') {
            const data = msg.data as { sessionId?: string } & Partial<PartialTranscript>
            if (data.sessionId && !sessionIdRef.current) {
              sessionIdRef.current = data.sessionId
              setSessionId(data.sessionId)
            }
            if (data.text) {
              handlePartial(data as PartialTranscript)
            }
          }

          if (msg.type === 'final_transcript') {
            const segments = msg.data as TranscriptSegment[]
            setLines(segments.map((s, i) => ({
              id: `f-${i}`, speaker: s.speaker, text: s.text, isFinal: true, start: s.start,
            })))
            setStatus('processing')
          }

          if (msg.type === 'session_end') {
            const data = msg.data as { reportId: string; sessionId: string; cost?: SessionCostSummary }
            setSessionId(data.sessionId)
            setReportId(data.reportId)
            if (data.cost) setSessionCost(data.cost)
            setStatus('done')
            cleanup()
          }

          if (msg.type === 'error') {
            const data = msg.data as { message: string }
            setErrorMessage(data.message)
            setStatus('error')
          }
        } catch { /* ignore parse errors */ }
      }

      ws.onclose = () => {
        if (!intentionalCloseRef.current && reconnectCountRef.current < WS_MAX_RECONNECT_ATTEMPTS) {
          reconnectCountRef.current++
          setTimeout(() => {
            connectWebSocket().then((newWs) => { wsRef.current = newWs }).catch(console.error)
          }, WS_RECONNECT_DELAY_MS)
        }
      }

    return ws
  }

  const startRecording = useCallback(async () => {
    try {
      setStatus('recording')
      setLines([])
      openLineIdRef.current = null
      shownSentencesRef.current = 0
      lastTextLengthRef.current = 0
      recentSentencesRef.current = []
      setDuration(0)
      setRecordedDuration(0)
      setErrorMessage(null)
      setSessionCost(null)
      localChunksRef.current = []
      startTimeRef.current = Date.now()
      pausedTotalMsRef.current = 0
      isPausedRef.current = false
      setIsPaused(false)

      // ── Capture audio ────────────────────────────────────────────────────────
      setSystemAudioLost(false)
      const streams = await openAudioStreams(audioSourceRef.current, () => setSystemAudioLost(true))
      streamsRef.current = streams

      // Run the audio graph at 16kHz so the browser resamples with a proper filter.
      // Our downsample() just drops samples (no filter), which smears consonants and tones.
      const ctx = new AudioContext({ sampleRate: STT_SAMPLE_RATE })
      audioContextRef.current = ctx

      // Mix every source (mic, system sound) into one signal
      const mixer = ctx.createGain()
      for (const stream of streams) ctx.createMediaStreamSource(stream).connect(mixer)

      // Analyser for waveform (on the mix)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      analyserRef.current = analyser
      mixer.connect(analyser)

      const finalSource: AudioNode = mixer

      // ── ScriptProcessorNode → PCM Int16 → WebSocket (for AssemblyAI realtime)
      // ScriptProcessorNode is deprecated but AudioWorklet requires a separate file
      // 1024 buffer = ~64ms chunks → faster partial transcript updates
      const scriptProcessor = ctx.createScriptProcessor(1024, 1, 1)
      scriptProcessorRef.current = scriptProcessor
      finalSource.connect(scriptProcessor)
      scriptProcessor.connect(ctx.destination) // needed to keep it active

      // ── MediaRecorder → WebM (for batch STT after Stop) ─────────────────────
      const dest = ctx.createMediaStreamDestination()
      finalSource.connect(dest)

      const recorder = new MediaRecorder(dest.stream, { mimeType: 'audio/webm;codecs=opus' })
      mediaRecorderRef.current = recorder

      // ── Connect WebSocket ─────────────────────────────────────────────────────
      const ws = await connectWebSocket()
      wsRef.current = ws

      // ── Start streaming PCM chunks ────────────────────────────────────────────
      scriptProcessor.onaudioprocess = (event) => {
        if (ws.readyState !== WebSocket.OPEN) return

        const input = event.inputBuffer.getChannelData(0)
        const float32 = isPausedRef.current ? new Float32Array(input.length) : input
        // Downsample to 16kHz (AssemblyAI realtime requires 16kHz PCM)
        const downsampled = downsample(float32, ctx.sampleRate, STT_SAMPLE_RATE)
        const pcm = float32ToInt16(downsampled)
        const base64 = btoa(String.fromCharCode(...new Uint8Array(pcm)))
        sendWS('audio_chunk', base64)
      }

      // ── MediaRecorder chunks → backend + local store ──────────────────────────
      recorder.ondataavailable = (e) => {
        if (e.data.size === 0) return
        // Lưu local để download sau
        localChunksRef.current.push(e.data)
        // Gửi lên server để batch STT
        if (ws.readyState === WebSocket.OPEN) {
          e.data.arrayBuffer().then((buf) => {
            const base64 = btoa(String.fromCharCode(...new Uint8Array(buf)))
            sendWS('audio_batch_chunk', base64)
          }).catch(console.error)
        }
      }

      recorder.start(1000) // batch chunks every 1s

      // ── Audio level animation (from analyser) ─────────────────────────────────
      const dataArray = new Uint8Array(analyser.frequencyBinCount)
      const updateLevel = () => {
        analyser.getByteFrequencyData(dataArray)
        const avg = dataArray.reduce((a, b) => a + b, 0) / dataArray.length
        setAudioLevel(isPausedRef.current ? 0 : avg / 255)
        levelAnimRef.current = requestAnimationFrame(updateLevel)
      }
      levelAnimRef.current = requestAnimationFrame(updateLevel)

      // ── Duration timer ────────────────────────────────────────────────────────
      timerRef.current = setInterval(() => setDuration(elapsedSeconds()), 1000)

    } catch (err) {
      setStatus('error')
      setErrorMessage(err instanceof Error ? err.message : 'Failed to start recording')
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const togglePause = useCallback(() => {
    const recorder = mediaRecorderRef.current
    if (isPausedRef.current) {
      pausedTotalMsRef.current += Date.now() - pauseStartedAtRef.current
      isPausedRef.current = false
      if (recorder?.state === 'paused') recorder.resume()
    } else {
      pauseStartedAtRef.current = Date.now()
      isPausedRef.current = true
      if (recorder?.state === 'recording') recorder.pause()
    }
    setIsPaused(isPausedRef.current)
    setDuration(elapsedSeconds())
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const stopRecording = useCallback(() => {
    setStatus('processing')
    setRecordedDuration(elapsedSeconds())
    if (isPausedRef.current) {
      pausedTotalMsRef.current += Date.now() - pauseStartedAtRef.current
      isPausedRef.current = false
      setIsPaused(false)
    }
    scriptProcessorRef.current?.disconnect()
    mediaRecorderRef.current?.stop()
    stopStreams(streamsRef.current)
    streamsRef.current = []
    if (timerRef.current) clearInterval(timerRef.current)
    if (levelAnimRef.current) cancelAnimationFrame(levelAnimRef.current)
    setAudioLevel(0)
    sendWS('session_end')
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const downloadAudio = useCallback(() => {
    const chunks = localChunksRef.current
    if (chunks.length === 0) return
    const blob = new Blob(chunks, { type: 'audio/webm;codecs=opus' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const ts = new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-')
    a.download = `recording-${ts}.webm`
    a.click()
    URL.revokeObjectURL(url)
  }, [])

  return {
    status, lines, sessionId, reportId, sessionCost, errorMessage,
    audioLevel, duration, recordedDuration, translateLang,
    setTranslateLang: handleSetTranslateLang,
    sourceLang, setSourceLang: handleSetSourceLang,
    audioSource, setAudioSource: handleSetAudioSource, systemAudioLost,
    speakersExpected, setSpeakersExpected: handleSetSpeakersExpected,
    isPaused, togglePause,
    startRecording, stopRecording, downloadAudio,
  }
}
