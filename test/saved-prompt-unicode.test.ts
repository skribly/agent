/*
 * normalizePrompts (src/shared/prompt-suggest.ts) cuts a saved prompt's text to 20 000 UTF-16 units and its title to
 * 120. A cut inside an emoji leaves half of a surrogate pair, which shows as a replacement character and is written
 * to the settings file as an escape.
 */
import { describe, expect, it } from 'vitest'
import { normalizePrompts } from '../src/shared/prompt-suggest'

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
const one = (prompt: Record<string, unknown>) => normalizePrompts({ library: [prompt] }).library[0]

describe('normalizePrompts', () => {
  it('keeps short prompts and cuts long ones to the limits', () => {
    const p = one({ id: 'a', title: 'Short', text: 'Hello' })
    expect([p.title, p.text]).toEqual(['Short', 'Hello'])
    const long = one({ id: 'b', title: 't'.repeat(200), text: 'x'.repeat(25_000) })
    expect([long.title.length, long.text.length]).toEqual([120, 20_000])
  })

  it('does not cut an emoji in half at the end of the text', () => {
    const p = one({ id: 'c', title: 'Emoji', text: `${'x'.repeat(19_999)}😀tail` })
    expect(LONE_SURROGATE.test(p.text)).toBe(false)
  })

  it('does not cut an emoji in half at the end of the title', () => {
    const p = one({ id: 'd', title: `${'t'.repeat(119)}😀tail`, text: 'Hello' })
    expect(LONE_SURROGATE.test(p.title)).toBe(false)
  })
})
