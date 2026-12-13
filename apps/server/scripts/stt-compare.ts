/**
 * So sánh chất lượng phiên âm trên file ghi âm thật.
 *
 * Cách chạy (từ thư mục gốc repo):
 *   npx tsx apps/server/scripts/stt-compare.ts <thư-mục-chứa-file-audio>
 *
 * Chạy cùng một file qua:
 *   - AssemblyAI STT-3.7 (model app đang dùng)  — cần ASSEMBLYAI_API_KEY
 *   - Gemini (GEMINI_MODEL, mặc định gemini-3.8-flash) — cần GEMINI_API_KEY
 *   - ElevenLabs Scribe v3 (tùy chọn)            — cần ELEVENLABS_API_KEY
 * Key đọc từ .env ở gốc repo. Kết quả ghi ra <thư-mục>/stt-compare/<tên-file>.md
 *
 * Chỉ dùng file không chứa thông tin mật của khách hàng: audio được gửi tới các nhà cung cấp trên.
 */
import { readdir, readFile, writeFile, mkdir } from 'fs/promises'
import { join, extname, basename, resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { config as loadEnv } from 'dotenv'
import { AssemblyAI } from 'assemblyai'
import { GoogleGenerativeAI } from '@google/generative-ai'
import { GoogleAIFileManager, FileState } from '@google/generative-ai/server'

loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env') })

const AUDIO_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4', '.webm': 'audio/webm', '.ogg': 'audio/ogg',
}

interface Result { provider: string; seconds: number; text: string }

async function viaAssemblyAI(file: string): Promise<string> {
  const client = new AssemblyAI({ apiKey: process.env.ASSEMBLYAI_API_KEY ?? '' })
  const t = await client.transcripts.transcribe({
    audio: file,
    speech_models: ['assemblyai-stt-3-7', 'universal-2'],
    speaker_labels: true, language_detection: true, disfluencies: false, format_text: true,
  })
  if (t.status === 'error') throw new Error(t.error ?? 'unknown')
  return (t.utterances ?? []).map((u) => `Speaker ${u.speaker}: ${u.text}`).join('\n') || (t.text ?? '')
}

async function viaGemini(file: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY ?? ''
  const files = new GoogleAIFileManager(key)
  const up = await files.uploadFile(file, { mimeType: AUDIO_EXT[extname(file).toLowerCase()] ?? 'audio/mpeg', displayName: basename(file) })
  while ((await files.getFile(up.file.name)).state === FileState.PROCESSING) await new Promise((r) => setTimeout(r, 2000))
  const model = new GoogleGenerativeAI(key).getGenerativeModel({
    model: process.env.GEMINI_MODEL ?? 'gemini-3.8-flash',
    generationConfig: { thinkingConfig: { thinkingLevel: 'minimal' } } as object,
  })
  const res = await model.generateContent([
    { fileData: { mimeType: up.file.mimeType, fileUri: up.file.uri } },
    { text: 'Transcribe this audio verbatim in its original language. Label speakers as "Speaker A:", "Speaker B:", one turn per line. Do not summarize or translate.' },
  ])
  files.deleteFile(up.file.name).catch(() => undefined)
  return res.response.text().trim()
}

async function viaElevenLabs(file: string): Promise<string> {
  const form = new FormData()
  form.append('model_id', 'scribe_v3')
  form.append('diarize', 'true')
  form.append('file', new Blob([await readFile(file)]), basename(file))
  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY ?? '' }, body: form,
  })
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  const data = (await res.json()) as { text: string; words?: { text: string; speaker_id?: string; type?: string }[] }
  if (!data.words?.length) return data.text
  const lines: string[] = []
  let speaker = '', line = ''
  for (const w of data.words) {
    if (w.type === 'spacing' || w.type === 'audio_event') { if (w.type === 'spacing') line += ' '; continue }
    if (w.speaker_id && w.speaker_id !== speaker) { if (line.trim()) lines.push(`${speaker}: ${line.trim()}`); speaker = w.speaker_id; line = '' }
    line += w.text
  }
  if (line.trim()) lines.push(`${speaker}: ${line.trim()}`)
  return lines.join('\n')
}

async function timed(provider: string, fn: () => Promise<string>): Promise<Result> {
  const start = Date.now()
  try { return { provider, seconds: (Date.now() - start) / 1000, text: await fn() } }
  catch (err) { return { provider, seconds: (Date.now() - start) / 1000, text: `LỖI: ${err instanceof Error ? err.message : String(err)}` } }
}

async function main(): Promise<void> {
  const dir = process.argv[2]
  if (!dir) { console.error('Usage: npx tsx apps/server/scripts/stt-compare.ts <audio-folder>'); process.exit(1) }
  const outDir = join(dir, 'stt-compare')
  await mkdir(outDir, { recursive: true })
  const audio = (await readdir(dir)).filter((f) => extname(f).toLowerCase() in AUDIO_EXT)
  if (audio.length === 0) { console.error('Không tìm thấy file audio (.mp3 .wav .m4a .mp4 .webm .ogg)'); process.exit(1) }

  for (const name of audio) {
    const file = join(dir, name)
    console.log(`→ ${name}`)
    const jobs = [timed('AssemblyAI STT-3.7', () => viaAssemblyAI(file)), timed('Gemini', () => viaGemini(file))]
    if (process.env.ELEVENLABS_API_KEY) jobs.push(timed('ElevenLabs Scribe v3', () => viaElevenLabs(file)))
    const results = await Promise.all(jobs)
    const md = [`# ${name}`, '', ...results.flatMap((r) => [`## ${r.provider}`, '', r.text, ''])].join('\n')
    await writeFile(join(outDir, `${basename(name, extname(name))}.md`), md, 'utf8')
    for (const r of results) console.log(`   ${r.provider}: ${r.text.startsWith('LỖI') ? r.text.slice(0, 120) : 'ok'}`)
  }
  console.log(`\nXong. Mở các file .md trong ${outDir} để so sánh.`)
}

void main()
