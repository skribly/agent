/*
 * Verifies reply quote generation and quoted prompt composition for replying
 * to an earlier agent answer in a long chat.
 */

import { describe, expect, it } from 'vitest'
import { composeMessageWithReply, createReplyQuote } from '../src/shared/reply-quote'

describe('reply-quote', () => {
  it('creates truncated preview and formats a quoted reply message', () => {
    const quote = createReplyQuote({
      id: 'msg-42',
      role: 'assistant',
      author: 'Claude',
      text: 'We should migrate the queue table first and add an index on status.',
      at: 1_000
    })

    expect(quote.author).toBe('Claude')
    expect(quote.preview).toContain('migrate the queue table')

    const composed = composeMessageWithReply('Sounds good, let us do that now.', quote)
    expect(composed).toContain('Replying to Claude (msg-42):')
    expect(composed).toContain('> We should migrate the queue table first')
    expect(composed).toContain('Sounds good, let us do that now.')
  })

  it('returns plain trimmed text when no quote is supplied', () => {
    expect(composeMessageWithReply('  Hello  ')).toBe('Hello')
  })
})
