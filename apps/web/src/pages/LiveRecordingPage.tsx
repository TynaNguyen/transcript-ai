/**
 * Live Recording Page
 *
 * Idle:       choose spoken language, number of speakers, translation language → Start
 * Recording:  transcript fills the screen height; side panel lets you change spoken and
 *             translation language mid-session and rename speakers
 * Processing: spinner while the final transcript and report are made
 */

import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Mic, Square, ArrowLeft, AlertCircle, Globe, Download, Users, Languages } from 'lucide-react'
import { formatDuration } from '@transcript/shared'
import { useLiveRecording } from '../hooks/useLiveRecording.js'
import { useAppSettings } from '../App.js'
import Waveform from '../components/Waveform.js'
import LiveTranscriptFeed from '../components/LiveTranscriptFeed.js'
import PauseButton from '../components/PauseButton.js'
import ChoiceButtons from '../components/ChoiceButtons.js'
import { canCaptureSystemAudio, SYSTEM_AUDIO_UNAVAILABLE } from '../hooks/audio-capture.js'
import type { AudioSource } from '@transcript/shared'
import SpeakerRenameList from '../components/SpeakerRenameList.js'
import { api } from '../api/client.js'
import { useT } from '../i18n/index.js'
import { languageName } from '../i18n/language-names.js'

const SPOKEN_LANGS = [null, 'vi', 'en', 'fr'] as const
const TRANSLATE_LANGS = [null, 'vi', 'en', 'fr'] as const
const SPEAKER_COUNTS = [null, 1, 2, 3, 4, 5, 6] as const

export default function LiveRecordingPage() {
  const navigate = useNavigate()
  const t = useT()
  const { settings } = useAppSettings()
  const defaultSourceLang = settings?.liveRecording.defaultSourceLang ?? 'en'
  const defaultTranslateLang = settings?.liveRecording.defaultTranslateLang ?? 'vi'
  const systemAudioSupported = canCaptureSystemAudio()
  const {
    status, lines, sessionId, reportId, sessionCost, errorMessage,
    audioLevel, duration, recordedDuration,
    translateLang, setTranslateLang, sourceLang, setSourceLang,
    speakersExpected, setSpeakersExpected, isPaused, togglePause,
    startRecording, stopRecording, downloadAudio,
    audioSource, setAudioSource, systemAudioLost,
  } = useLiveRecording({
    initialSourceLang: defaultSourceLang,
    initialTranslateLang: defaultTranslateLang,
    initialAudioSource: systemAudioSupported ? (settings?.liveRecording.defaultAudioSource ?? 'mic') : 'mic',
  })

  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>({})
  const speakers = [...new Set(lines.map((l) => l.speaker))]

  const spokenOptions = SPOKEN_LANGS.map((v) => ({ value: v, label: v === null ? t('common.auto') : languageName(v) }))
  const translateOptions = TRANSLATE_LANGS.map((v) => ({ value: v, label: v === null ? t('common.off') : languageName(v) }))
  const speakerOptions = SPEAKER_COUNTS.map((v) => ({ value: v, label: v === null ? t('common.auto') : String(v) }))
  const audioOptions: { value: AudioSource; label: string }[] = [
    { value: 'mic', label: t('audio.mic') },
    { value: 'mic+system', label: t('audio.micAndSystem') },
    { value: 'system', label: t('audio.system') },
  ]

  function handleRenameSpeaker(label: string, name: string) {
    setSpeakerNames((prev) => ({ ...prev, [label]: name }))
    if (sessionId) api.sessions.renameSpeaker(sessionId, label, name).catch(() => undefined)
  }

  useEffect(() => {
    if (status === 'done' && reportId && sessionId) {
      navigate(`/session/${sessionId}/report/${reportId}`, { state: { cost: sessionCost } })
    }
  }, [status, reportId, sessionId, sessionCost, navigate])

  const isRecording = status === 'recording'

  return (
    // While recording the page itself never scrolls: only the transcript box does,
    // so the side panel (languages, speakers) always stays in view
    <main className={`bg-bg flex flex-col ${isRecording ? 'h-screen overflow-hidden' : 'min-h-screen'}`}>
      <header className="sticky top-0 z-10 bg-surface border-b border-border h-14 flex-none flex items-center px-6 gap-4">
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-1.5 text-small text-text-2 hover:text-text transition-colors"
        >
          <ArrowLeft size={15} />
          {t('nav.back')}
        </button>
        <div className="h-4 w-px bg-border" />
        <h1 className="text-heading">{t('home.liveTitle')}</h1>
        {status === 'idle' && (
          <p className="ml-auto text-tiny text-text-3 max-w-xs text-right">{t('live.legalNotice')}</p>
        )}
      </header>

      {/* ── Recording: full-height transcript + side panel ── */}
      {isRecording && (
        <div className="flex-1 min-h-0 w-full max-w-7xl mx-auto px-6 py-6 flex gap-6">
          <section className="card flex-1 min-w-0 flex flex-col min-h-0">
            <div className="flex items-center justify-between gap-4 pb-5 border-b border-border flex-none">
              <div className="flex items-center gap-3">
                <span className={`w-2.5 h-2.5 rounded-full ${isPaused ? 'bg-amber-500' : 'bg-red-500 animate-pulse'}`} />
                <span className="font-mono text-title tabular-nums">{formatDuration(duration)}</span>
                {isPaused && <span className="text-small text-amber-600 font-medium">{t('live.paused')}</span>}
              </div>
              <Waveform level={audioLevel} isActive={!isPaused} />
              <div className="flex items-center gap-2">
                <PauseButton isPaused={isPaused} onToggle={togglePause} />
                <button
                  onClick={stopRecording}
                  className="flex items-center gap-2 bg-red-500 hover:bg-red-600 text-white
                             font-semibold px-5 py-2.5 rounded-md transition-colors text-body"
                >
                  <Square size={14} fill="currentColor" />
                  {t('live.stop')}
                </button>
              </div>
            </div>
            {systemAudioLost && (
              <p className="flex items-center gap-2 text-small text-amber-700 bg-amber-50 rounded-md px-3 py-2 mt-4 flex-none">
                <AlertCircle size={15} className="shrink-0" />{t('audio.lost')}
              </p>
            )}
            <p className="text-tiny text-text-3 uppercase tracking-wide font-medium pt-5 pb-3 flex-none">
              {t('live.transcriptHeading')}
            </p>
            <div className="flex-1 min-h-0">
              <LiveTranscriptFeed lines={lines} speakerNames={speakerNames} fill />
            </div>
          </section>

          <aside className="w-80 shrink-0 space-y-4 overflow-y-auto">
            <div className="card space-y-4">
              <div>
                <p className="flex items-center gap-2 text-small font-medium mb-2">
                  <Globe size={14} className="text-text-2" />{t('live.spokenLanguage')}
                </p>
                <ChoiceButtons options={spokenOptions} value={sourceLang as (typeof SPOKEN_LANGS)[number]} onChange={setSourceLang} size="small" />
              </div>
              <div>
                <p className="flex items-center gap-2 text-small font-medium mb-2">
                  <Languages size={14} className="text-text-2" />{t('live.translateTo')}
                </p>
                <ChoiceButtons options={translateOptions} value={translateLang} onChange={setTranslateLang} size="small" />
              </div>
              <p className="text-tiny text-text-3">{t('live.changeAnytime')}</p>
            </div>

            {speakers.length > 0 && (
              <div className="card">
                <p className="text-small font-medium text-text-2 mb-3">{t('live.renameSpeakers')}</p>
                <SpeakerRenameList speakers={speakers} speakerNames={speakerNames} onRename={handleRenameSpeaker} />
              </div>
            )}
          </aside>
        </div>
      )}

      {!isRecording && (
        <div className="w-full max-w-content mx-auto px-6 py-10 space-y-6">
          {status === 'idle' && (
            <div className="card space-y-6">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Globe size={14} className="text-text-2" />
                  <span className="text-body font-medium">{t('live.spokenLanguage')}</span>
                </div>
                <ChoiceButtons options={spokenOptions} value={sourceLang as (typeof SPOKEN_LANGS)[number]} onChange={setSourceLang} />
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Mic size={14} className="text-text-2" />
                  <span className="text-body font-medium">{t('audio.source')}</span>
                </div>
                {systemAudioSupported ? (
                  <>
                    <ChoiceButtons options={audioOptions} value={audioSource} onChange={setAudioSource} />
                    <p className="text-tiny text-text-3 mt-1">{t('audio.hint')}</p>
                  </>
                ) : (
                  <p className="text-small text-text-3">{t('audio.notSupported')}</p>
                )}
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Users size={14} className="text-text-2" />
                  <span className="text-body font-medium">{t('live.speakerCount')}</span>
                </div>
                <ChoiceButtons options={speakerOptions} value={speakersExpected as (typeof SPEAKER_COUNTS)[number]} onChange={setSpeakersExpected} />
                <p className="text-tiny text-text-3 mt-1">{t('live.speakerCountHint')}</p>
              </div>

              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Languages size={14} className="text-text-2" />
                  <span className="text-body font-medium">{t('live.translateTo')}</span>
                </div>
                <ChoiceButtons options={translateOptions} value={translateLang} onChange={setTranslateLang} />
              </div>

              <button
                onClick={() => void startRecording()}
                className="btn-primary w-full flex items-center justify-center gap-2 py-3"
              >
                <Mic size={16} />
                {t('common.startRecording')}
              </button>
            </div>
          )}

          {status === 'processing' && (
            <div className="card flex flex-col items-center py-12 gap-4">
              <div className="w-8 h-8 border-2 border-border border-t-primary rounded-full animate-spin" />
              <div className="text-center">
                <p className="text-heading font-semibold">{t('live.processingTitle')}</p>
                <p className="text-small text-text-2 mt-1">{t('live.processingDetail')}</p>
              </div>
              {recordedDuration > 0 && (
                <button onClick={downloadAudio} className="btn-secondary flex items-center gap-2 text-small py-2 px-4 mt-2">
                  <Download size={14} />
                  {t('live.downloadAudio', { duration: formatDuration(recordedDuration) })}
                </button>
              )}
            </div>
          )}

          {status === 'error' && (
            <div className="card border-red-200 bg-red-50">
              <div className="flex items-start gap-3">
                <AlertCircle size={18} className="text-red-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-body font-medium text-red-700">{t('live.failed')}</p>
                  <p className="text-small text-red-600 mt-1">
                    {errorMessage === SYSTEM_AUDIO_UNAVAILABLE ? t(window.relayDesktop?.platform === 'darwin' ? 'audio.unavailableMac' : 'audio.unavailable') : errorMessage}
                  </p>
                  <button onClick={() => window.location.reload()} className="btn-secondary mt-4 text-small py-2">
                    {t('common.tryAgain')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  )
}
