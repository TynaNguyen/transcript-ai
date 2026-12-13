import type { UiLanguage } from '@transcript/shared'
import { api } from '../api/client.js'
import { useAppSettings } from '../App.js'
import { UI_LANGUAGES, useUiLanguage } from '../i18n/index.js'

/** EN / VI / FR toggle for the app's interface. Saves right away. */
export default function LanguageSwitcher() {
  const { settings, setSettings } = useAppSettings()
  const current = useUiLanguage()

  function choose(lang: UiLanguage) {
    if (!settings || lang === current) return
    setSettings({ ...settings, uiLanguage: lang })
    api.settings.update({ uiLanguage: lang }).then(setSettings).catch(() => {
      setSettings({ ...settings, uiLanguage: current })
    })
  }

  return (
    <div className="flex items-center gap-0.5 bg-surface border border-border rounded-full p-0.5">
      {UI_LANGUAGES.map((l) => (
        <button
          key={l.value}
          onClick={() => choose(l.value)}
          title={l.label}
          className={`px-2.5 py-1 rounded-full text-tiny font-semibold uppercase transition-colors ${
            l.value === current ? 'bg-primary text-white' : 'text-text-2 hover:text-text'
          }`}
        >
          {l.value}
        </button>
      ))}
    </div>
  )
}
