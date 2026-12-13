/**
 * Split a growing live utterance into finished sentences + the sentence still being spoken.
 *
 * Some STT providers (Gemini Transcribe) keep one utterance open for 20+ seconds.
 * Each finished sentence becomes its own fixed line that is translated once, so the
 * user can follow along instead of waiting for the speaker to pause.
 */

/** A sentence end (. ? ! …) followed by a space: the speaker has moved on */
const SENTENCE_END = /[.!?…](?=\s)/g
/** No full stop for this long → cut at a comma or space so the translation keeps up */
const MAX_WAITING_CHARS = 160

function cutLongTail(tail: string): number {
  const window = tail.slice(0, MAX_WAITING_CHARS)
  const comma = Math.max(window.lastIndexOf(','), window.lastIndexOf(';'))
  if (comma > 40) return comma + 1
  const space = window.lastIndexOf(' ')
  return space > 0 ? space : MAX_WAITING_CHARS
}

export function splitFinishedSentences(text: string, isFinal: boolean): { finished: string[]; tail: string } {
  const finished: string[] = []
  let from = 0
  for (const match of text.matchAll(SENTENCE_END)) {
    const end = (match.index ?? 0) + 1
    const sentence = text.slice(from, end).trim()
    if (sentence) finished.push(sentence)
    from = end
  }

  let tail = text.slice(from).trim()
  while (tail.length > MAX_WAITING_CHARS) {
    const cut = cutLongTail(tail)
    finished.push(tail.slice(0, cut).trim())
    tail = tail.slice(cut).trim()
  }

  if (isFinal && tail) {
    finished.push(tail)
    tail = ''
  }
  return { finished, tail }
}
