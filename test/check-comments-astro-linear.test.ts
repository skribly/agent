/*
 * check-comments recognizes the beginning of an Astro file before its header comment in one pass,
 * with the same result as the earlier pattern.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../.tools/check-comments.mjs', import.meta.url), 'utf8')
const part = source.slice(source.indexOf('function astroPreamble('), source.indexOf('function headerEnd('))
const astroPreamble = new Function(`${part}\nreturn astroPreamble`)() as (text: string) => boolean

describe('Astro preamble in the comment check', () => {
  it('recognizes the same beginnings as the earlier pattern', () => {
    const earlier = /^\s*(?:---[ \t]*\r?\n)?\s*$/
    let seed = 3
    const random = (count: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    const parts = ['---', '-', ' ', '\t', '\r', '\n', 'a', '\u00a0']
    for (let count = 0; count < 3000; count += 1) {
      let text = ''
      const length = random(10)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)] ?? ''
      expect(astroPreamble(text)).toBe(earlier.test(text))
    }
  })

  it('reads a long beginning without repeated scans', () => {
    const started = Date.now()
    expect(astroPreamble('---' + ' '.repeat(100_000) + 'x\n')).toBe(false)
    expect(astroPreamble(' '.repeat(100_000) + '---\r\n')).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
