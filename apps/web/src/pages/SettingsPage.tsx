import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Eye, EyeOff, Check, AlertCircle, Loader } from 'lucide-react'
import type { AppSettings, SttProvider } from '@transcript/shared'
import { api } from '../api/client.js'
import { useAppSettings } from '../App.js'
import KeytermsField from '../components/KeytermsField.js'
import LanguageSwitcher from '../components/LanguageSwitcher.js'
import ChoiceButtons from '../components/ChoiceButtons.js'
import { canCaptureSystemAudio } from '../hooks/audio-capture.js'
import { useT, type MessageKey } from '../i18n/index.js'
import { languageName } from '../i18n/language-names.js'

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

interface SectionProps {
  title: string
  description?: string
  children: React.ReactNode
}

function Section({ title, description, children }: SectionProps) {
  return (
    <div className="card space-y-5">
      <div>
        <h2 className="text-heading font-semibold">{title}</h2>
        {description && <p className="text-small text-text-2 mt-1">{description}</p>}
      </div>
      {children}
    </div>
  )
}

interface ApiKeyFieldProps {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  hint?: string
}

function ApiKeyField({ label, value, onChange, placeholder, hint }: ApiKeyFieldProps) {
  const t = useT()
  const [visible, setVisible] = useState(false)
  return (
    <div>
      <label className="block text-small font-medium text-text mb-1.5">{label}</label>
      <div className="relative">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder ?? t('settings.keyPlaceholder')}
          className="input pr-10 font-mono text-small"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-text-3 hover:text-text-2"
          tabIndex={-1}
        >
          {visible ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
      {hint && <p className="text-tiny text-text-3 mt-1">{hint}</p>}
    </div>
  )
}

const STT_PROVIDERS: { value: SttProvider; label: string; description: MessageKey }[] = [
  { value: 'assemblyai', label: 'AssemblyAI', description: 'settings.stt.assemblyai' },
  { value: 'gemini-transcribe', label: 'Gemini 3.5 Transcribe', description: 'settings.stt.geminiTranscribe' },
  { value: 'gemini',     label: 'Gemini STT', description: 'settings.stt.gemini' },
  { value: 'deepgram',   label: 'Deepgram',   description: 'settings.stt.deepgram' },
]

const SOURCE_LANG_OPTIONS: (string | null)[] = [null, 'en', 'vi', 'fr', 'zh', 'ja', 'ko']

const TRANSLATE_LANG_OPTIONS: ('en' | 'fr' | 'vi' | null)[] = [null, 'vi', 'en', 'fr']

export default function SettingsPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const isSetup = searchParams.get('setup') === 'true'
  const t = useT()
  const { settings: contextSettings, setSettings: setContextSettings } = useAppSettings()

  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.settings.get()
      .then((s) => { setSettings(s); setLoading(false) })
      .catch(() => setLoading(false))
  }, [])

  function updateApiKey(provider: keyof AppSettings['apiKeys'], value: string) {
    setSettings((prev) =>
      prev ? { ...prev, apiKeys: { ...prev.apiKeys, [provider]: value } } : prev,
    )
  }

  function updateSttProvider(provider: SttProvider) {
    setSettings((prev) => (prev ? { ...prev, sttProvider: provider } : prev))
  }

  function updateVietnameseProvider(provider: SttProvider) {
    setSettings((prev) =>
      prev ? { ...prev, sttLanguageProviders: { ...prev.sttLanguageProviders, vi: provider } } : prev,
    )
  }

  function updateKeyterms(terms: string[]) {
    setSettings((prev) => (prev ? { ...prev, sttKeyterms: terms } : prev))
  }

  function updateLiveRecording(
    key: keyof AppSettings['liveRecording'],
    value: string | null,
  ) {
    setSettings((prev) =>
      prev ? { ...prev, liveRecording: { ...prev.liveRecording, [key]: value } } : prev,
    )
  }

  async function handleSave() {
    if (!settings) return
    setSaveState('saving')
    setErrorMsg('')
    try {
      // UI language is saved instantly by LanguageSwitcher — don't overwrite it with this page's copy
      const uiLanguage = contextSettings?.uiLanguage ?? settings.uiLanguage
      const saved = await api.settings.update({ ...settings, uiLanguage })
      setContextSettings(saved)
      setSaveState('saved')
      setTimeout(() => setSaveState('idle'), 2000)
      if (isSetup) navigate('/')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('settings.saveFailed'))
      setSaveState('error')
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-bg flex items-center justify-center">
        <Loader size={24} className="animate-spin text-text-3" />
      </main>
    )
  }

  if (!settings) {
    return (
      <main className="min-h-screen bg-bg flex items-center justify-center">
        <p className="text-text-2">{t('settings.loadFailed')}</p>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-bg">
      <header className="sticky top-0 z-10 bg-surface border-b border-border h-14 flex items-center px-6 gap-4">
        {!isSetup && (
          <>
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-1.5 text-small text-text-2 hover:text-text transition-colors"
            >
              <ArrowLeft size={15} />
              {t('nav.back')}
            </button>
            <div className="h-4 w-px bg-border" />
          </>
        )}
        <h1 className="text-heading">
          {isSetup ? t('settings.welcome') : t('nav.settings')}
        </h1>
        <div className="ml-auto">
          <LanguageSwitcher />
        </div>
      </header>

      <div className="max-w-content mx-auto px-6 py-10 space-y-6">

        {/* Setup notice */}
        {isSetup && (
          <div className="card border-amber-200 bg-amber-50">
            <div className="flex items-start gap-3">
              <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-body font-medium text-amber-800">{t('settings.keysRequired')}</p>
                <p className="text-small text-amber-700 mt-1">{t('settings.keysRequiredDetail')}</p>
              </div>
            </div>
          </div>
        )}

        {/* ── Interface language ── */}
        <Section title={`🌐 ${t('settings.uiLanguage')}`} description={t('settings.uiLanguageDetail')}>
          <LanguageSwitcher />
        </Section>

        {/* ── Category 1: API Keys ── */}
        <Section title={`🔑 ${t('settings.apiKeys')}`} description={t('settings.apiKeysDetail')}>
          <ApiKeyField
            label={t('settings.geminiKey')}
            value={settings.apiKeys.gemini}
            onChange={(v) => updateApiKey('gemini', v)}
            hint={t('settings.geminiKeyHint')}
          />

          <div className="border-t border-border pt-4 space-y-4">
            <div>
              <p className="text-small font-medium text-text mb-3">{t('settings.sttProvider')}</p>
              <div className="space-y-2">
                {STT_PROVIDERS.map((p) => (
                  <label
                    key={p.value}
                    className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                      settings.sttProvider === p.value
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:border-border-2'
                    }`}
                  >
                    <input
                      type="radio"
                      name="sttProvider"
                      value={p.value}
                      checked={settings.sttProvider === p.value}
                      onChange={() => updateSttProvider(p.value)}
                      className="mt-0.5 accent-primary"
                    />
                    <div>
                      <span className="text-small font-medium">{p.label}</span>
                      <p className="text-tiny text-text-3 mt-0.5">{t(p.description)}</p>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {settings.sttProvider === 'assemblyai' && (
              <ApiKeyField
                label={t('settings.providerKey', { provider: 'AssemblyAI' })}
                value={settings.apiKeys.assemblyai}
                onChange={(v) => updateApiKey('assemblyai', v)}
                hint="assemblyai.com → Dashboard → API Keys"
              />
            )}

            {settings.sttProvider === 'assemblyai' && (
              <KeytermsField value={settings.sttKeyterms} onChange={updateKeyterms} />
            )}

            {settings.sttProvider === 'deepgram' && (
              <ApiKeyField
                label={t('settings.providerKey', { provider: 'Deepgram' })}
                value={settings.apiKeys.deepgram}
                onChange={(v) => updateApiKey('deepgram', v)}
                hint="console.deepgram.com → API Keys"
              />
            )}

            {/* Vietnamese can use its own provider: tones are easy to mishear */}
            <div>
              <p className="text-small font-medium text-text mb-1">{t('settings.viProvider')}</p>
              <p className="text-tiny text-text-3 mb-2">{t('settings.viProviderHint')}</p>
              <div className="flex gap-2 flex-wrap">
                {(['gemini-transcribe', 'assemblyai'] as const).map((p) => (
                  <button
                    key={p}
                    onClick={() => updateVietnameseProvider(p)}
                    className={`px-3 py-1.5 rounded-md text-small font-medium border transition-colors ${
                      (settings.sttLanguageProviders?.vi ?? settings.sttProvider) === p
                        ? 'bg-primary text-white border-primary'
                        : 'border-border text-text-2 hover:text-text hover:border-border-2'
                    }`}
                  >
                    {STT_PROVIDERS.find((x) => x.value === p)?.label}
                  </button>
                ))}
              </div>
            </div>

            {(settings.sttProvider === 'gemini' || settings.sttProvider === 'gemini-transcribe') && (
              <p className="text-tiny text-text-3 bg-surface rounded-md p-3 border border-border">
                {t('settings.geminiSttNote')}
              </p>
            )}
          </div>
        </Section>

        {/* ── Category 2: Live Recording Defaults ── */}
        <Section title={`🎙 ${t('settings.liveDefaults')}`} description={t('settings.liveDefaultsDetail')}>
          <div>
            <p className="text-small font-medium text-text mb-2">{t('settings.defaultSpoken')}</p>
            <div className="flex gap-2 flex-wrap">
              {SOURCE_LANG_OPTIONS.map((value) => (
                <button
                  key={value ?? 'auto'}
                  onClick={() => updateLiveRecording('defaultSourceLang', value)}
                  className={`px-3 py-1.5 rounded-md text-small font-medium border transition-colors ${
                    settings.liveRecording.defaultSourceLang === value
                      ? 'bg-primary text-white border-primary'
                      : 'border-border text-text-2 hover:text-text hover:border-border-2'
                  }`}
                >
                  {value === null ? t('common.auto') : languageName(value)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-small font-medium text-text mb-2">{t('settings.defaultAudioSource')}</p>
            {canCaptureSystemAudio() ? (
              <ChoiceButtons
                options={[
                  { value: 'mic' as const, label: t('audio.mic') },
                  { value: 'mic+system' as const, label: t('audio.micAndSystem') },
                  { value: 'system' as const, label: t('audio.system') },
                ]}
                value={settings.liveRecording.defaultAudioSource ?? 'mic'}
                onChange={(v) => updateLiveRecording('defaultAudioSource', v)}
              />
            ) : (
              <p className="text-tiny text-text-3">{t('audio.notSupported')}</p>
            )}
          </div>

          <div>
            <p className="text-small font-medium text-text mb-2">{t('settings.defaultTranslate')}</p>
            <div className="flex gap-2 flex-wrap">
              {TRANSLATE_LANG_OPTIONS.map((value) => (
                <button
                  key={value ?? 'off'}
                  onClick={() => updateLiveRecording('defaultTranslateLang', value)}
                  className={`px-3 py-1.5 rounded-md text-small font-medium border transition-colors ${
                    settings.liveRecording.defaultTranslateLang === value
                      ? 'bg-primary text-white border-primary'
                      : 'border-border text-text-2 hover:text-text hover:border-border-2'
                  }`}
                >
                  {value === null ? t('common.off') : languageName(value)}
                </button>
              ))}
            </div>
          </div>
        </Section>

        {saveState === 'error' && (
          <div className="flex items-center gap-2 text-red-600 text-small">
            <AlertCircle size={15} />
            {errorMsg}
          </div>
        )}

        <button
          onClick={() => void handleSave()}
          disabled={saveState === 'saving'}
          className="btn-primary flex items-center justify-center gap-2 w-full py-3"
        >
          {saveState === 'saving' ? (
            <Loader size={16} className="animate-spin" />
          ) : saveState === 'saved' ? (
            <><Check size={16} /> {t('settings.saved')}</>
          ) : isSetup ? (
            t('settings.saveContinue')
          ) : (
            t('settings.save')
          )}
        </button>

      </div>
    </main>
  )
}
