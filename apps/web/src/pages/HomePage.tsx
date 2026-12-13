import { useNavigate } from 'react-router-dom'
import { Mic, FileText, Globe, Youtube, Video, Headphones, History, Settings } from 'lucide-react'
import { useT, type MessageKey } from '../i18n/index.js'
import LanguageSwitcher from '../components/LanguageSwitcher.js'

const SOURCE_TABS: { kind: string; label: MessageKey; icon: React.ReactNode; route: string }[] = [
  { kind: 'live',    label: 'tab.live',    icon: <Mic size={15} />,        route: '/live' },
  { kind: 'youtube', label: 'tab.youtube', icon: <Youtube size={15} />,    route: '/import/youtube' },
  { kind: 'pdf',     label: 'tab.pdf',     icon: <FileText size={15} />,   route: '/import/pdf' },
  { kind: 'web',     label: 'tab.web',     icon: <Globe size={15} />,      route: '/import/web' },
  { kind: 'video',   label: 'tab.video',   icon: <Video size={15} />,      route: '/import/video' },
  { kind: 'audio',   label: 'tab.audio',   icon: <Headphones size={15} />, route: '/import/audio' },
]

export default function HomePage() {
  const navigate = useNavigate()
  const t = useT()
  const activeKind = 'live'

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
        <button
          onClick={() => navigate('/settings')}
          className="flex items-center gap-1.5 text-small text-text-2 hover:text-text transition-colors"
        >
          <Settings size={15} />
          {t('nav.settings')}
        </button>
      </div>
      <h1 className="text-display mb-2">{t('home.title')}</h1>
      <p className="text-body text-text-2 mb-8">{t('home.subtitle')}</p>

      {/* Tab navigation */}
      <nav className="flex flex-wrap gap-1 bg-surface border border-border rounded-full p-1 mb-10">
        {SOURCE_TABS.map((tab) => (
          <button
            key={tab.kind}
            onClick={() => navigate(tab.route)}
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

      {/* Live recording CTA */}
      <div className="card w-full max-w-content space-y-4">
        <div>
          <h2 className="text-heading font-semibold">{t('home.liveTitle')}</h2>
          <p className="text-small text-text-2 mt-1">{t('home.liveDescription')}</p>
        </div>

        <div className="flex flex-col gap-2 text-small text-text-2">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-accent" />
            {t('home.feature1')}
          </div>
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-accent" />
            {t('home.feature2')}
          </div>
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-accent" />
            {t('home.feature3')}
          </div>
        </div>

        <button
          onClick={() => navigate('/live')}
          className="btn-primary flex items-center justify-center gap-2 w-full py-3"
        >
          <Mic size={16} />
          {t('common.startRecording')}
        </button>
      </div>
    </main>
  )
}
