/** Language names are always shown in their own language, whatever the UI language. */
const NAMES: Record<string, string> = {
  vi: 'Tiếng Việt',
  en: 'English',
  fr: 'Français',
  zh: '中文',
  ja: '日本語',
  ko: '한국어',
}

export function languageName(code: string): string {
  return NAMES[code] ?? code
}
