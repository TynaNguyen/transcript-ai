import { Pause, Play } from 'lucide-react'
import { useT } from '../i18n/index.js'

interface PauseButtonProps {
  isPaused: boolean
  onToggle: () => void
  compact?: boolean
}

/** Pause / Resume toggle shown next to the Stop button while recording */
export default function PauseButton({ isPaused, onToggle, compact = false }: PauseButtonProps) {
  const t = useT()
  const size = compact ? 11 : 14
  return (
    <button
      onClick={onToggle}
      title={isPaused ? t('live.resume') : t('live.pauseTitle')}
      className={`flex items-center border border-border-2 text-text hover:bg-border rounded-md
                  font-semibold transition-colors ${
                    compact ? 'gap-1.5 text-small px-3 py-1' : 'gap-2 text-body px-5 py-2.5'
                  }`}
    >
      {isPaused ? <Play size={size} fill="currentColor" /> : <Pause size={size} fill="currentColor" />}
      {isPaused ? t('live.resume') : t('live.pause')}
    </button>
  )
}
