/*
 * Tests of a reply to one earlier answer: the sent message carries the answer as a blockquote under a lead, an empty
 * answer adds nothing, and the bar names the answer with its first line of text, cut when it is long.
 */
import { describe, expect, it } from 'vitest'
import { replyLabel, replyQuote, withReply } from '../src/shared/chat-reply'

describe('reply to an earlier answer', () => {
  it('puts the quoted answer before the message', () => {
    expect(withReply('Why?', 'First line\n\nSecond line')).toBe(
      'W odpowiedzi na:\n> First line\n> \n> Second line\n\nWhy?\n'
    )
  })
  it('adds nothing without an answer', () => {
    expect(withReply('Why?', undefined)).toBe('Why?')
    expect(replyQuote('   ')).toBe('')
  })
  it('names the answer with its first line', () => {
    expect(replyLabel('\n## Use **a** cache\nmore')).toBe('Use **a** cache')
    expect(replyLabel('x'.repeat(120))).toHaveLength(80)
  })
})
