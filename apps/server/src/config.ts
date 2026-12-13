import { config as dotenvConfig } from 'dotenv'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

// .env nằm ở root repo (3 cấp lên từ apps/server/src/)
const __dirname = dirname(fileURLToPath(import.meta.url))
dotenvConfig({ path: resolve(__dirname, '../../../.env') })

function optional(key: string, fallback = ''): string {
  return process.env[key] ?? fallback
}

export const config = {
  port: parseInt(optional('PORT', '3001'), 10),
  nodeEnv: optional('NODE_ENV', 'development'),
  corsOrigin: optional('CORS_ORIGIN') || 'http://localhost:5173',
  // When set, Hono serves the React build at this path (Electron production mode)
  electronWebRoot: optional('ELECTRON_WEB_ROOT'),

  // LLM — optional fallback; user configures their own key via Settings page
  geminiApiKey: optional('GEMINI_API_KEY'),
  openrouterFreeKey: optional('OPENROUTER_FREE_KEY'),
  openrouterPaidKey: optional('OPENROUTER_PAID_KEY'),
  // Gemini model for reports, chat, translation and PDF/video extraction.
  // Override with GEMINI_MODEL in .env to try another model without code changes.
  geminiModel: optional('GEMINI_MODEL', 'gemini-3.8-flash'),
  // Speech-to-text models of Gemini 3.5 Transcribe (file and live)
  geminiTranscribeModel: optional('GEMINI_TRANSCRIBE_MODEL', 'gemini-3.5-transcribe'),
  geminiTranscribeLiveModel: optional('GEMINI_TRANSCRIBE_LIVE_MODEL', 'gemini-3.5-transcribe-live'),

  // STT — optional fallback; user configures their own key via Settings page
  sttProvider: optional('STT_PROVIDER', 'assemblyai') as import('@transcript/shared').SttProvider,
  assemblyaiKey: optional('ASSEMBLYAI_API_KEY'),
  deepgramKey: optional('DEEPGRAM_API_KEY'),
  gladiaKey: optional('GLADIA_API_KEY'),
} as const
