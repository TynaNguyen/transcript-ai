/**
 * UI translations (EN / VI / FR). Usage: const t = useT(); t('home.title')
 * Placeholders: t('live.downloadAudio', { duration: '1:23' }) fills {duration}.
 */
import { useCallback } from 'react'
import type { UiLanguage } from '@transcript/shared'
import { useAppSettings } from '../App.js'
import { en, type MessageKey } from './en.js'
import { vi } from './vi.js'
import { fr } from './fr.js'

export type { MessageKey }
export type TFunction = (key: MessageKey, vars?: Record<string, string | number>) => string

const DICTIONARIES: Record<UiLanguage, Record<MessageKey, string>> = { en, vi, fr }

export const UI_LANGUAGES: { value: UiLanguage; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'vi', label: 'Tiếng Việt' },
  { value: 'fr', label: 'Français' },
]

export function translate(lang: UiLanguage, key: MessageKey, vars?: Record<string, string | number>): string {
  const text = DICTIONARIES[lang][key] ?? en[key]
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (match, name: string) => String(vars[name] ?? match))
}

export function useUiLanguage(): UiLanguage {
  const { settings } = useAppSettings()
  return settings?.uiLanguage ?? 'en'
}

export function useT(): TFunction {
  const lang = useUiLanguage()
  return useCallback((key, vars) => translate(lang, key, vars), [lang])
}
