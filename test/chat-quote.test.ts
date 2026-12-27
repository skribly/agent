/*
 * Tests of the quotes for the next prompt. quoteBlock: a selected span becomes a Markdown blockquote, blank edges are
 * dropped, and an empty or whitespace-only selection yields nothing. quoteCode: lines of a file become a code block
 * under their path and line range, code that holds a fence stays whole, and a long quote is cut and says so.
 */
import { describe, expect, it } from 'vitest'
import { QUOTE_CHARS, QUOTE_LINES, quoteBlock, quoteCode } from '../src/shared/chat-quote'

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

describe('quoteCode', () => {
  it('puts the lines under their path and range', () => {
    expect(quoteCode({ path: 'src/a.ts', start: 3, end: 4, code: '  one()\r\n  two()' })).toBe(
      '`src/a.ts:3-4`\n```\n  one()\n  two()\n```\n\n'
    )
    expect(quoteCode({ path: 'src/a.ts', start: 7, end: 7, code: 'x' })).toBe('`src/a.ts:7`\n```\nx\n```\n\n')
  })

  it('says when the lines are old or not saved', () => {
    const lines = { path: 'a', start: 1, end: 1, code: 'x' }
    expect(quoteCode({ ...lines, old: true })).toContain('`a:1` (the old version, before the change)\n')
    expect(quoteCode({ ...lines, unsaved: true })).toContain('`a:1` (with changes that are not saved yet)\n')
  })

  it('keeps code that holds a fence, and a path with a backtick or a line break, in one block', () => {
    const quote = quoteCode({ path: 'a`b\nc.md', start: 1, end: 3, code: '```js\nx\n```' })
    expect(quote).toContain('````\n```js\nx\n```\n````')
    expect(quote.split('\n')[0]).toBe('``a`b\\u000ac.md:1-3``')
  })

  it('cuts a long quote and says so, and gives nothing for blank lines', () => {
    const many = quoteCode({ path: 'a', start: 1, end: 500, code: Array.from({ length: 500 }, () => 'x').join('\n') })
    expect(many.split('\n').filter((line) => line === 'x')).toHaveLength(QUOTE_LINES)
    expect(many).toContain('(only the beginning is quoted)')
    expect(quoteCode({ path: 'a', start: 1, end: 1, code: 'x'.repeat(50_000) }).length).toBeLessThan(QUOTE_CHARS + 100)
    expect(quoteCode({ path: 'a', start: 1, end: 2, code: ' \n\t' })).toBe('')
  })
})
