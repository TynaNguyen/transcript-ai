import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { llm } from '../llm/router.js'

export const translateRoutes = new Hono()

const LANG_NAMES: Record<string, string> = { en: 'English', fr: 'French', vi: 'Vietnamese' }

/**
 * Live lines are cut at sentence ends, sometimes mid-thought. The previous sentences
 * are sent as context so the model can link a half sentence to what came before,
 * but it must translate only the current text.
 */
function interpreterSystemPrompt(targetLang: string): string {
  return [
    `You are a live interpreter translating a meeting into ${LANG_NAMES[targetLang]}.`,
    'You get CONTEXT (what the speaker said just before) and CURRENT (the new text).',
    'Translate only CURRENT. Use CONTEXT only to understand meaning: who or what is being talked about,',
    'and how CURRENT continues a sentence that was cut in the middle.',
    'If CURRENT is the second half of a sentence, translate it so it reads as the natural continuation of the previous part.',
    'Never translate or repeat CONTEXT. Return only the translation of CURRENT, with no quotes or notes.',
  ].join('\n')
}

// POST /api/translate/segment — dịch 1 câu ngắn real-time
translateRoutes.post(
  '/segment',
  zValidator('json', z.object({
    text: z.string().min(1).max(1000),
    targetLang: z.enum(['en', 'fr', 'vi']),
    /** Up to 3 sentences said just before `text`, oldest first */
    context: z.array(z.string().max(1000)).max(3).optional(),
  })),
  async (c) => {
    const { text, targetLang, context = [] } = c.req.valid('json')
    console.warn('[TRANSLATE] segment request: lang=%s text=%s', targetLang, text.slice(0, 60))

    const result = await llm.complete({
      systemPrompt: interpreterSystemPrompt(targetLang),
      prompt: context.length > 0
        ? `<context>\n${context.join('\n')}\n</context>\n\n<current>\n${text}\n</current>`
        : `<current>\n${text}\n</current>`,
      tier: 'final',
      sensitive: true,  // transcript content — phải dùng no-training model
    })

    return c.json({ success: true, data: { translation: result.text.replace(/<\/?(current|context)>/g, '').trim() } })
  },
)
