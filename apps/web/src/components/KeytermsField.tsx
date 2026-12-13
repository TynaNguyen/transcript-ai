import { useState } from 'react'
import { STT_KEYTERMS_MAX, STT_KEYTERM_MAX_LENGTH } from '@transcript/shared'
import { useT } from '../i18n/index.js'

interface KeytermsFieldProps {
  value: string[]
  onChange: (terms: string[]) => void
}

/** One term per line (commas also work). Trims, drops blanks and duplicates. */
function parseKeyterms(text: string): string[] {
  const terms = text
    .split(/[\n,]/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
  return [...new Set(terms)]
}

export default function KeytermsField({ value, onChange }: KeytermsFieldProps) {
  const t = useT()
  const [draft, setDraft] = useState(() => value.join('\n'))
  const terms = parseKeyterms(draft)
  const tooMany = terms.length > STT_KEYTERMS_MAX
  const tooLong = terms.filter((t) => t.length > STT_KEYTERM_MAX_LENGTH)

  function handleChange(text: string) {
    setDraft(text)
    onChange(parseKeyterms(text))
  }

  return (
    <div>
      <label className="block text-small font-medium text-text mb-1.5">
        {t('keyterms.label')}
      </label>
      <textarea
        value={draft}
        onChange={(e) => handleChange(e.target.value)}
        rows={6}
        placeholder={t('keyterms.placeholder')}
        className="input w-full font-mono text-small"
      />
      <p className="text-tiny text-text-3 mt-1">
        {t('keyterms.hint', { count: terms.length, max: STT_KEYTERMS_MAX, maxLength: STT_KEYTERM_MAX_LENGTH })}
      </p>
      {(tooMany || tooLong.length > 0) && (
        <p className="text-tiny text-red-600 mt-1">
          {tooMany && `${t('keyterms.tooMany', { max: STT_KEYTERMS_MAX })} `}
          {tooLong.length > 0 && t('keyterms.tooLong', { terms: tooLong.join(', ') })}
        </p>
      )}
    </div>
  )
}
