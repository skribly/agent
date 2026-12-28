/*
 * Reply to one earlier answer: the Reply action on an agent answer marks that answer for the next message, and the
 * sent message carries the answer as a Markdown blockquote under a short lead, so in a long chat it is clear which
 * answer the message is about. The bar above the composer names the answer with its first line.
 */
import { quoteBlock } from './chat-quote'

export const REPLY_LEAD = 'W odpowiedzi na:'
export const REPLY_LABEL_CHARS = 80

export function replyQuote(answer: string): string {
  const quoted = quoteBlock(answer)
  return quoted ? `${REPLY_LEAD}\n${quoted}` : ''
}

export function withReply(text: string, answer: string | undefined): string {
  const quoted = answer === undefined ? '' : replyQuote(answer)
  if (!quoted) return text
  return text.trim() ? `${quoted}${text.trim()}\n` : quoted.trimEnd()
}

export function replyLabel(answer: string): string {
  const line =
    answer
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((l) => l.replace(/^[#>*\-\s]+/, '').trim())
      .find(Boolean) ?? ''
  const flat = line.replace(/\s+/g, ' ')
  return flat.length > REPLY_LABEL_CHARS ? `${flat.slice(0, REPLY_LABEL_CHARS - 1).trimEnd()}…` : flat
}
