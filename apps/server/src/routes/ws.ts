/**
 * WebSocket handler — Live Recording
 *
 * Client → server messages:
 *   { type: 'audio_chunk', data: base64 }        — raw PCM Int16 @ 16kHz → realtime STT
 *   { type: 'audio_batch_chunk', data: base64 }  — WebM/Opus → ghi file → batch STT sau Stop
 *   { type: 'session_end' }
 *
 * Server → client messages:
 *   { type: 'partial_transcript', data: PartialTranscript | { sessionId } }
 *   { type: 'final_transcript', data: TranscriptSegment[] }
 *   { type: 'session_end', data: { reportId, sessionId } }
 *   { type: 'error', data: { message } }
 */

import type { WebSocket } from 'ws'
import type { WSMessage, PartialTranscript } from '@transcript/shared'
import {
  startLiveSession,
  appendBatchChunk,
  finalizeLiveSession,
} from '../ingestors/live.js'
import { generateReport } from '../report/generator.js'
import { stt } from '../stt/adapter.js'
import type { SttStreamOptions } from '../stt/adapter.js'

function send(ws: WebSocket, msg: WSMessage): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg))
}

export async function handleLiveSession(ws: WebSocket, sttOptions: SttStreamOptions = {}): Promise<void> {
  let session: Awaited<ReturnType<typeof startLiveSession>> | null = null
  let streamController: ReadableStreamDefaultController<Uint8Array> | null = null

  // Collect isFinal realtime segments as fallback if batch STT fails
  const liveSegments: import('@transcript/shared').TranscriptSegment[] = []

  // Tạo session
  try {
    session = await startLiveSession()
    send(ws, {
      type: 'partial_transcript',
      sessionId: session.sessionId,
      data: { sessionId: session.sessionId, started: true },
    })
  } catch (err) {
    send(ws, { type: 'error', sessionId: 'unknown', data: { message: String(err) } })
    ws.close()
    return
  }

  // Spoken language can change mid-session (set_language): we restart realtime STT
  // with the new language and remember every language used for the final transcript.
  let realtimeOptions: SttStreamOptions = { ...sttOptions }
  const languagesUsed = new Set<string>(sttOptions.languageCode ? [sttOptions.languageCode] : ['auto'])

  // Đóng stream an toàn — tránh ERR_INVALID_STATE khi close() gọi 2 lần
  function closeStream() {
    if (!streamController) return
    const ctrl = streamController
    streamController = null
    try { ctrl.close() } catch { /* already closed */ }
  }

  /** Start a realtime STT stream; `offsetSec` shifts its timestamps to session time */
  let generation = 0
  function startRealtime(options: SttStreamOptions, offsetSec: number) {
    const myGeneration = ++generation
    const audioStream = new ReadableStream<Uint8Array>({
      start(ctrl) { streamController = ctrl },
    })
    ;(async () => {
    try {
      for await (const partial of stt.streamTranscribe(audioStream, options)) {
        const typedPartial = partial.start != null
          ? { ...partial, start: partial.start + offsetSec } as PartialTranscript
          : partial as PartialTranscript
        // After a language switch the old stream may still send its last words:
        // the client already froze that line, so don't show them twice
        if (myGeneration !== generation) continue
        send(ws, {
          type: 'partial_transcript',
          sessionId: session!.sessionId,
          data: typedPartial,
        })
        // Keep final segments server-side — used as fallback if batch STT fails
        if (typedPartial.isFinal && typedPartial.text?.trim()) {
          liveSegments.push({
            speaker: typedPartial.speaker ?? 'Speaker 1',
            text: typedPartial.text,
            start: typedPartial.start ?? 0,
            end: typedPartial.start ?? 0,
            confidence: 1,
          })
        }
      }
    } catch (err) {
      console.error('[WS] Realtime STT error:', err)
      // Non-fatal: vẫn có batch STT sau khi Stop
    }
    })()
  }

  const sessionStartedAt = Date.now()
  startRealtime(realtimeOptions, 0)

  /** One language all session → use it. Several → auto-detect, but keep the provider
   *  of a language that has its own (e.g. Vietnamese → Gemini Transcribe). */
  function finalTranscriptOptions(): SttStreamOptions {
    const { languageCode: _ignored, ...rest } = realtimeOptions
    if (languagesUsed.size === 1) {
      const only = [...languagesUsed][0]
      return only === 'auto' ? rest : { ...rest, languageCode: only! }
    }
    return { ...rest, languagesUsed: [...languagesUsed].filter((l) => l !== 'auto') }
  }

  ws.on('message', async (raw) => {
    if (!session) return
    try {
      const msg = JSON.parse(String(raw)) as { type: string; data?: string | null }

      if (msg.type === 'set_language') {
        const languageCode = msg.data ?? undefined
        console.warn('[WS] spoken language changed to', languageCode ?? 'auto')
        closeStream()
        const { languageCode: _old, ...rest } = realtimeOptions
        realtimeOptions = { ...rest, ...(languageCode !== undefined && { languageCode }) }
        languagesUsed.add(languageCode ?? 'auto')
        startRealtime(realtimeOptions, (Date.now() - sessionStartedAt) / 1000)
        return
      }

      if (msg.type === 'audio_chunk' && msg.data) {
        // PCM Int16 → feed vào realtime STT
        const buf = Buffer.from(msg.data, 'base64')
        try { streamController?.enqueue(new Uint8Array(buf)) } catch { /* stream closed */ }
      }

      if (msg.type === 'audio_batch_chunk' && msg.data) {
        // WebM/Opus → lưu để batch STT sau
        const buf = Buffer.from(msg.data, 'base64')
        appendBatchChunk(session, new Uint8Array(buf))
      }

      if (msg.type === 'session_end') {
        closeStream()
        setImmediate(async () => {
          try {
            const content = await finalizeLiveSession(session!, liveSegments, finalTranscriptOptions())
            send(ws, {
              type: 'final_transcript',
              sessionId: session!.sessionId,
              data: content.transcript ?? [],
            })
            const { reportId, llmUsage } = await generateReport(content, {
              sessionId: session!.sessionId,
              template: 'meeting-minutes',
            })
            const sttProvider = 'assemblyai'
            const audioDurationSec = content.meta.duration ?? 0
            // AssemblyAI Universal Streaming: ~$0.37/hr; Gemini audio: ~$0.06/hr (billed as tokens)
            const STT_COST_PER_SEC: Record<string, number> = {
              assemblyai: 0.37 / 3600,
              gemini: 0.06 / 3600,
            }
            const sttCostUsd = audioDurationSec * (STT_COST_PER_SEC[sttProvider] ?? 0)
            send(ws, {
              type: 'session_end',
              sessionId: session!.sessionId,
              data: {
                reportId,
                sessionId: session!.sessionId,
                cost: {
                  llm: llmUsage,
                  stt: { provider: sttProvider, audioDurationSec, costUsd: sttCostUsd },
                },
              },
            })
          } catch (err) {
            send(ws, {
              type: 'error',
              sessionId: session!.sessionId,
              data: { message: `Finalization failed: ${String(err)}` },
            })
          }
        })
      }
    } catch (err) {
      send(ws, {
        type: 'error',
        sessionId: session?.sessionId ?? 'unknown',
        data: { message: String(err) },
      })
    }
  })

  ws.on('close', closeStream)
  ws.on('error', closeStream)
}
