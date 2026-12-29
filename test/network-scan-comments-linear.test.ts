/*
 * The network scanner removes comment lines in one pass through the source.
 */
import { describe, expect, it } from 'vitest'
import { withoutComments } from '../scripts/lib/network-scan.mjs'

const earlier = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('comment lines in the network scanner', () => {
  it('removes the same comments as the earlier patterns', () => {
    const parts = ['a', '/', '//', ' ', '\t', '\n', '\r', '\u2028', '\u2029', '/*', '*/', '\u00a0']
    let seed = 128
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      expect(withoutComments(text)).toBe(earlier(text))
    }
    expect(withoutComments('fetch(url)\n  // fetch(other)\nnext()')).toBe('fetch(url)\n\nnext()')
  })

  it('reads a long source with many blank lines in one pass', () => {
    const blanks = '\n'.repeat(100_000)
    const started = Date.now()
    expect(withoutComments(`${blanks}a`) === `${blanks}a`).toBe(true)
    expect(withoutComments(`${blanks}// comment\nb`)).toBe('\nb')
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
