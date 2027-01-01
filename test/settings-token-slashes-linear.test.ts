/*
 * Tracker settings remove final slashes from addresses of token pages by reading from the end.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { withoutFinalSlashes } from '../src/shared/slash-edges'

const source = readFileSync(new URL('../src/renderer/src/views/Settings.tsx', import.meta.url), 'utf8')

const readers = source
  .split('\n')
  .filter((line) => line.includes('tokenUrl: (url) =>') && line.includes('withoutFinalSlashes'))
  .map((line) => {
    const expression = line
      .trim()
      .replace(/^tokenUrl: \(url\) => /, '')
      .replace(/,$/, '')
    return new Function('url', 'withoutFinalSlashes', `return ${expression}`) as (
      url: string,
      trim: (value: string) => string
    ) => string | undefined
  })

const earlier: ((url: string) => string | undefined)[] = [
  (url) => `${(url || 'https://tracker.skribly.pl').replace(/\/+$/, '')}/profile#tokens`,
  (url) => (/^https?:\/\/./.test(url) ? `${url.replace(/\/+$/, '')}/my/account` : undefined),
  (url) => `${(url || 'https://gitlab.com').replace(/\/+$/, '')}/-/user_settings/personal_access_tokens`
]

describe('final slashes in token page addresses', () => {
  it('builds the same addresses as the earlier pattern', () => {
    expect(readers).toHaveLength(3)
    const inputs = ['', '/', '///', 'https://example.test', 'https://example.test///', 'https://example.test/a//b/']
    for (let count = 0; count < 1000; count += 1) {
      let text = ''
      let value = count
      for (let index = 0; index < 5; index += 1) {
        text += ['/', 'a', '\n', '.'][value % 4]
        value = Math.floor(value / 4)
      }
      inputs.push(text, `https://${text}`, `http://example.test/${text}`)
    }
    for (const input of inputs) {
      readers.forEach((reader, index) => {
        expect(reader(input, withoutFinalSlashes)).toBe(earlier[index]?.(input))
      })
    }
  })

  it('reads a long address with many slashes in one pass', () => {
    const url = `https://example.test/${'/'.repeat(100_000)}end`
    const started = Date.now()
    expect(readers[0]?.(`${url}///`, withoutFinalSlashes)).toBe(`${url}/profile#tokens`)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
