/*
 * Recognised window text removes final spaces and tabs from each line by reading from the end.
 */
import { describe, expect, it } from 'vitest'
import { cleanText } from '../src/main/services/window-text'
import { maskText } from '../src/shared/transfer'

const earlier = (stdout: string): string =>
  stdout
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => maskText(line.replace(/[ \t]+$/g, '')))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

describe('final spaces in recognised window text', () => {
  it('cleans the same text as the earlier pattern', () => {
    const parts = ['a', ' ', '\t', '\n', '\r', '\uFEFF', '\u00a0', 'password=example']
    let seed = 124
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 3000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      expect(cleanText(text)).toBe(earlier(text))
    }
    expect(cleanText('a \t\nb\t c\t')).toBe('a\nb\t c')
  })

  it('reads a long line with many spaces in one pass', () => {
    const line = `a${' \t'.repeat(50_000)}b`
    const started = Date.now()
    expect(cleanText(`${line} \t\nc`) === `${line}\nc`).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
