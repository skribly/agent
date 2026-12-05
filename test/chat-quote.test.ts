/*
 * Tests of quoteBlock: a selected span becomes a Markdown blockquote, blank
 * edges are dropped, and an empty or whitespace-only selection yields nothing.
 */
import { describe, expect, it } from 'vitest'
import { quoteBlock } from '../src/shared/chat-quote'

describe('quoteBlock', () => {
  it('quotes a multi-line span and trims blank edges', () => {
    expect(quoteBlock('\n  hello\nworld  \n\n')).toBe('>   hello\n> world  \n\n')
    expect(quoteBlock('one')).toBe('> one\n\n')
  })

  it('returns nothing for an empty selection', () => {
    expect(quoteBlock('')).toBe('')
    expect(quoteBlock('   \n\t\n')).toBe('')
  })
})
