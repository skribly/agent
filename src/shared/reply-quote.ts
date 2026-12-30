/*
 * Builds and formats quoted reply references so a user can reply directly to an
 * earlier agent answer with a "Replying to" preview bar and structured context.
 */

export interface ReplyTargetMessage {
  id: string
  role: 'assistant' | 'user'
  author?: string
  text: string
  at: number
}

export interface ReplyQuote {
  messageId: string
  author: string
  preview: string
  excerpt: string
  at: number
}

function cleanWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function createReplyQuote(
  message: ReplyTargetMessage,
  options?: { previewMax?: number; excerptMax?: number }
): ReplyQuote {
  const previewMax = Math.max(20, options?.previewMax ?? 90)
  const excerptMax = Math.max(60, options?.excerptMax ?? 400)
  const clean = cleanWhitespace(message.text)

  const preview = clean.length <= previewMax ? clean : `${clean.slice(0, previewMax - 1).trimEnd()}…`
  const excerpt = clean.length <= excerptMax ? clean : `${clean.slice(0, excerptMax - 1).trimEnd()}…`

  return {
    messageId: message.id,
    author: message.author?.trim() || (message.role === 'assistant' ? 'Agent' : 'User'),
    preview,
    excerpt,
    at: message.at
  }
}

export function composeMessageWithReply(body: string, quote?: ReplyQuote): string {
  const trimmed = body.trim()
  if (!quote) return trimmed
  const quotedLines = quote.excerpt
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
  const header = `Replying to ${quote.author} (${quote.messageId}):`
  return `${header}\n${quotedLines}\n\n${trimmed}`
}
