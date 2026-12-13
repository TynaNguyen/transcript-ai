/**
 * Scrolling transcript feed hiển thị real-time
 */

import { useEffect, useRef } from 'react'
import { formatTimestamp } from '@transcript/shared'
import type { LiveTranscriptLine } from '../hooks/useLiveRecording.js'
import { useT } from '../i18n/index.js'

interface LiveTranscriptFeedProps {
  lines: LiveTranscriptLine[]
  speakerNames: Record<string, string>  // label → display name
  /** Fill the parent's height instead of a fixed short box */
  fill?: boolean
}

const SPEAKER_COLORS = [
  'text-blue-600',
  'text-purple-600',
  'text-green-600',
  'text-orange-600',
  'text-pink-600',
]

function getSpeakerColor(speaker: string): string {
  const num = parseInt(speaker.replace(/\D/g, '') || '1', 10) - 1
  return SPEAKER_COLORS[num % SPEAKER_COLORS.length] ?? SPEAKER_COLORS[0]!
}

export default function LiveTranscriptFeed({ lines, speakerNames, fill = false }: LiveTranscriptFeedProps) {
  const t = useT()
  const scrollRef = useRef<HTMLDivElement>(null)
  /** Follow new lines only while the user is at the bottom (so they can scroll up to re-read) */
  const followRef = useRef(true)

  // Scroll only this box — scrollIntoView would also scroll the whole page
  useEffect(() => {
    const box = scrollRef.current
    if (box && followRef.current) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' })
  }, [lines])

  function handleScroll() {
    const box = scrollRef.current
    if (box) followRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80
  }

  if (lines.length === 0) {
    return (
      <div className="flex items-center justify-center h-32 text-text-3 text-small">
        {t('feed.empty')}
      </div>
    )
  }

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className={`space-y-4 overflow-y-auto pr-2 ${fill ? 'h-full' : 'max-h-72'}`}
    >
      {lines.map((line) => {
        const displayName = speakerNames[line.speaker] ?? line.speaker
        const colorClass = getSpeakerColor(line.speaker)

        return (
          <div
            key={line.id}
            className={`transition-opacity ${line.isFinal ? 'opacity-100' : 'opacity-60'}`}
          >
            <div className="flex items-baseline gap-2 mb-0.5">
              <span className={`text-tiny font-semibold uppercase tracking-wide ${colorClass}`}>
                {displayName}
              </span>
              {line.start !== undefined && (
                <span className="text-tiny text-text-3 font-mono">
                  {formatTimestamp(line.start)}
                </span>
              )}
            </div>
            <p className="text-body text-text leading-relaxed">
            {line.text}
            {!line.isFinal && (
              <span className="inline-block w-0.5 h-4 bg-text-2 ml-0.5 align-middle animate-pulse" />
            )}
          </p>

            {/* Translation */}
            {line.translating && (
              <p className="text-small text-text-3 mt-0.5 flex items-center gap-1.5">
                <span className="inline-block w-3 h-3 border border-text-3 border-t-transparent rounded-full animate-spin" />
                {t('feed.translating')}
              </p>
            )}
            {line.translation && !line.translating && (
              <p className="text-small text-accent mt-0.5 leading-relaxed">
                {line.translation}
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}
