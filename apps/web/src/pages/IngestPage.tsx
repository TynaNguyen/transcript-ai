/**
 * IngestPage — unified import page cho YouTube, PDF, Web, Video, Audio
 * Mỗi tab là 1 panel riêng. Sau khi submit → navigate /session/:id/report/:reportId
 */

import { useState, useRef, useCallback, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Mic, Youtube, FileText, Globe, Video, Headphones, Upload, AlertCircle, Check, History } from 'lucide-react'
import { api } from '../api/client.js'
import { useToast } from '../components/Toast.js'
import { useT, type MessageKey } from '../i18n/index.js'
import LanguageSwitcher from '../components/LanguageSwitcher.js'

type IngestKind = 'youtube' | 'pdf' | 'web' | 'video' | 'audio'

const ALL_TABS = [
  { kind: 'live'    as const, label: 'tab.live'    as MessageKey, icon: <Mic size={15} />,        route: '/live' },
  { kind: 'youtube' as const, label: 'tab.youtube' as MessageKey, icon: <Youtube size={15} />,    route: '/import/youtube' },
  { kind: 'pdf'     as const, label: 'tab.pdf'     as MessageKey, icon: <FileText size={15} />,   route: '/import/pdf' },
  { kind: 'web'     as const, label: 'tab.web'     as MessageKey, icon: <Globe size={15} />,      route: '/import/web' },
  { kind: 'video'   as const, label: 'tab.video'   as MessageKey, icon: <Video size={15} />,      route: '/import/video' },
  { kind: 'audio'   as const, label: 'tab.audio'   as MessageKey, icon: <Headphones size={15} />, route: '/import/audio' },
]

const TABS = ALL_TABS.filter((tab) => tab.kind !== 'live') as Array<{ kind: IngestKind; label: MessageKey; icon: React.ReactNode; route: string }>

const ACCEPT: Record<string, string> = {
  pdf:   '.pdf,application/pdf',
  video: '.mp4,.mov,.avi,.mkv,.webm',
  audio: '.mp3,.wav,.m4a,.ogg,.flac,.aac,.webm',
}

const HINT: Record<IngestKind, MessageKey> = {
  youtube: 'ingest.hint.youtube',
  pdf:     'ingest.hint.pdf',
  web:     'ingest.hint.web',
  video:   'ingest.hint.video',
  audio:   'ingest.hint.audio',
}

// Steps shown while processing
const STEPS: Record<IngestKind, MessageKey[]> = {
  youtube: ['ingest.step.fetchCaptions', 'ingest.step.analyze', 'ingest.step.report'],
  pdf:     ['ingest.step.upload', 'ingest.step.extractText', 'ingest.step.report'],
  web:     ['ingest.step.fetchPage', 'ingest.step.parse', 'ingest.step.report'],
  video:   ['ingest.step.upload', 'ingest.step.transcribe', 'ingest.step.report'],
  audio:   ['ingest.step.upload', 'ingest.step.transcribe', 'ingest.step.report'],
}

// Rough time per step in ms (visual only — for pacing the step indicator)
const STEP_DURATIONS: Record<IngestKind, number[]> = {
  youtube: [2000, 3000, 5000],
  pdf:     [1000, 3000, 5000],
  web:     [2000, 2000, 5000],
  video:   [5000, 30000, 8000],
  audio:   [3000, 20000, 8000],
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function IngestPage() {
  const navigate = useNavigate()
  const { addToast } = useToast()
  const t = useT()
  const params = useParams<{ kind?: IngestKind }>()
  const [activeKind, setActiveKind] = useState<IngestKind>(params.kind ?? 'youtube')
  const isMounted = useRef(true)
  useEffect(() => { isMounted.current = true; return () => { isMounted.current = false } }, [])

  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [currentStep, setCurrentStep] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const stepTimers = useRef<ReturnType<typeof setTimeout>[]>([])

  // Advance step indicator while loading
  useEffect(() => {
    if (!loading) {
      stepTimers.current.forEach(clearTimeout)
      stepTimers.current = []
      setCurrentStep(0)
      return
    }
    const durations = STEP_DURATIONS[activeKind]
    let elapsed = 0
    stepTimers.current = durations.map((d, i) => {
      elapsed += d
      return setTimeout(() => setCurrentStep(i + 1), elapsed)
    })
    return () => stepTimers.current.forEach(clearTimeout)
  }, [loading, activeKind])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    if (loading) return
    const dropped = e.dataTransfer.files[0]
    if (dropped) setFile(dropped)
  }, [loading])

  function switchTab(kind: IngestKind) {
    setActiveKind(kind)
    setUrl('')
    setFile(null)
    setError(null)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)

    try {
      let result: import('../api/client.js').IngestResult

      switch (activeKind) {
        case 'youtube':
          result = await api.ingest.youtube(url.trim())
          break
        case 'web':
          result = await api.ingest.web(url.trim())
          break
        case 'pdf':
          if (!file) throw new Error(t('ingest.error.selectPdf'))
          result = await api.ingest.pdf(file)
          break
        case 'video':
          if (!file) throw new Error(t('ingest.error.selectVideo'))
          result = await api.ingest.video(file)
          break
        case 'audio':
          if (!file) throw new Error(t('ingest.error.selectAudio'))
          result = await api.ingest.audio(file)
          break
      }

      const navState = result.llmUsage ? { cost: { llm: result.llmUsage } } : undefined
      if (isMounted.current) {
        navigate(`/session/${result.sessionId}/report/${result.reportId}`, { state: navState })
      } else {
        addToast({
          title: t('ingest.toast.title'),
          message: t('ingest.toast.message', { kind: activeKind.toUpperCase() }),
          action: {
            label: t('ingest.toast.view'),
            onClick: () => navigate(`/session/${result.sessionId}/report/${result.reportId}`, { state: navState }),
          },
        })
      }
    } catch (err) {
      if (isMounted.current) {
        setError(err instanceof Error ? err.message : t('common.somethingWrong'))
      }
    } finally {
      if (isMounted.current) setLoading(false)
    }
  }

  const isUrlKind = activeKind === 'youtube' || activeKind === 'web'
  const canSubmit = loading ? false : isUrlKind ? url.trim().length > 0 : file !== null
  const steps = STEPS[activeKind]

  return (
    <main className="min-h-screen bg-bg flex flex-col items-center pt-16 px-6">
      <div className="w-full max-w-content flex justify-end items-center gap-4 mb-6">
        <LanguageSwitcher />
        <button
          onClick={() => navigate('/sessions')}
          className="flex items-center gap-1.5 text-small text-text-2 hover:text-text transition-colors"
        >
          <History size={15} />
          {t('nav.sessions')}
        </button>
      </div>
      <h1 className="text-display mb-2">{t('home.title')}</h1>
      <p className="text-body text-text-2 mb-8">{t('home.subtitle')}</p>

      {/* Tab bar */}
      <nav className="flex flex-wrap gap-1 bg-surface border border-border rounded-full p-1 mb-10">
        {ALL_TABS.map((tab) => (
          <button
            key={tab.kind}
            onClick={() => {
              if (tab.kind === 'live') { navigate('/live'); return }
              switchTab(tab.kind as IngestKind)
              navigate(tab.route)
            }}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-small font-medium
                        transition-colors select-none
                        ${tab.kind === activeKind
                          ? 'bg-primary text-white'
                          : 'text-text-2 hover:text-text hover:bg-surface-2'
                        }`}
          >
            {tab.icon}
            {t(tab.label)}
          </button>
        ))}
      </nav>

      {/* Panel */}
      <form onSubmit={(e) => void handleSubmit(e)} className="card w-full max-w-content space-y-5">
        <div>
          <h2 className="text-heading font-semibold capitalize">{t(TABS.find((tab) => tab.kind === activeKind)?.label ?? 'tab.youtube')}</h2>
          <p className="text-small text-text-2 mt-1">{t(HINT[activeKind])}</p>
        </div>

        {/* URL input */}
        {isUrlKind && (
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={activeKind === 'youtube' ? 'https://youtube.com/watch?v=...' : 'https://...'}
            disabled={loading}
            className="input w-full"
            autoFocus
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        )}

        {/* File upload */}
        {!isUrlKind && (
          <div
            onClick={() => !loading && fileRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); if (!loading) setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors
                        ${dragging ? 'border-primary bg-primary/10' : file ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'}`}
          >
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT[activeKind]}
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              disabled={loading}
            />
            <Upload size={24} className="mx-auto mb-2 text-text-3" />
            {file ? (
              <div>
                <p className="text-small font-medium text-text">{file.name}</p>
                <p className="text-tiny text-text-3 mt-0.5">{formatFileSize(file.size)}</p>
              </div>
            ) : (
              <p className="text-small text-text-2">{t('ingest.dropzone')}</p>
            )}
            <p className="text-tiny text-text-3 mt-1">{(ACCEPT[activeKind] ?? '').replace(/\./g, '').toUpperCase()}</p>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="flex items-start gap-2 text-small text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Submit */}
        <button
          type="submit"
          disabled={!canSubmit}
          className="btn-primary w-full py-3 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? t('ingest.working') : t('ingest.generate')}
        </button>

        {/* Step progress */}
        {loading && (
          <div className="space-y-2 pt-1">
            {steps.map((label, i) => {
              const done = i < currentStep
              const active = i === currentStep
              return (
                <div key={label} className={`flex items-center gap-2.5 text-small transition-opacity ${done || active ? 'opacity-100' : 'opacity-30'}`}>
                  <div className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-colors
                    ${done ? 'bg-green-500' : active ? 'bg-primary' : 'bg-border'}`}
                  >
                    {done
                      ? <Check size={10} className="text-white" />
                      : active
                        ? <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                        : null}
                  </div>
                  <span className={done ? 'text-text-3 line-through' : active ? 'text-text font-medium' : 'text-text-3'}>
                    {t(label)}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </form>
    </main>
  )
}
