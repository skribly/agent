/*
 * Translated interface text keeps its final whitespace by finding where the text ends.
 */
import { describe, expect, it } from 'vitest'
import { normalizeKey, shouldTranslate } from '../src/shared/i18n'
import { renderText } from '../src/renderer/src/i18n/dom'

const earlier = (orig: string, lookup: (key: string) => string | undefined): string => {
  const key = normalizeKey(orig)
  if (!/\p{L}/u.test(key)) return orig
  if (!shouldTranslate(key) && key.length > 3) return orig
  const t = lookup(key)
  if (t === undefined) return orig
  const lead = /^\s*/.exec(orig)?.[0] ?? ''
  const trail = /\s*$/.exec(orig.slice(lead.length))?.[0] ?? ''
  return lead + t + trail
}

const lookup = (key: string): string | undefined => (key.includes('brak') ? undefined : 'translated')

describe('whitespace around translated interface text', () => {
  it('keeps the same surrounding whitespace as the earlier pattern', () => {
    const parts = ['ab', ' ', '\t', '\n', '\r', '\u00a0', '\u2028', '\uFEFF', 'brak', '1']
    let seed = 131
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 3000; count += 1) {
      let text = ''
      const length = random(10)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      expect(renderText(text, lookup)).toBe(earlier(text, lookup))
    }
    expect(renderText('  Ustawienia \n', lookup)).toBe('  translated \n')
  })

  it('reads translated text with many internal spaces in one pass', () => {
    const text = `Ustawienia${' '.repeat(100_000)}aplikacji \n`
    const started = Date.now()
    expect(renderText(text, lookup)).toBe('translated \n')
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
