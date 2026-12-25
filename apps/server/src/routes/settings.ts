import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { STT_KEYTERMS_MAX, STT_KEYTERM_MAX_LENGTH } from '@transcript/shared'
import { getSettings, updateSettings } from '../settings/store.js'

export const settingsRoutes = new Hono()

const PROVIDERS = ['assemblyai', 'deepgram', 'gemini', 'gladia', 'gemini-transcribe'] as const

const settingsPatchSchema = z.object({
  apiKeys: z
    .object({
      gemini: z.string().optional(),
      assemblyai: z.string().optional(),
      deepgram: z.string().optional(),
      gladia: z.string().optional(),
    })
    .optional(),
  sttProvider: z.enum(PROVIDERS).optional(),
  sttLanguageProviders: z
    .object({ vi: z.enum(PROVIDERS).optional(), en: z.enum(PROVIDERS).optional(), fr: z.enum(PROVIDERS).optional() })
    .optional(),
  uiLanguage: z.enum(['en', 'vi', 'fr']).optional(),
  sttKeyterms: z
    .array(z.string().trim().min(1).max(STT_KEYTERM_MAX_LENGTH))
    .max(STT_KEYTERMS_MAX)
    .optional(),
  liveRecording: z
    .object({
      defaultSourceLang: z.string().nullable().optional(),
      defaultTranslateLang: z.enum(['en', 'fr', 'vi']).nullable().optional(),
      defaultAudioSource: z.enum(['mic', 'mic+system', 'system']).optional(),
    })
    .optional(),
})

// GET /api/settings
settingsRoutes.get('/', async (c) => {
  const settings = await getSettings()
  return c.json({ success: true, data: settings })
})

// PUT /api/settings
settingsRoutes.put(
  '/',
  zValidator('json', settingsPatchSchema),
  async (c) => {
    const patch = c.req.valid('json')
    const updated = await updateSettings(patch as Parameters<typeof updateSettings>[0])
    return c.json({ success: true, data: updated })
  },
)
