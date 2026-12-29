/*
 * Tracker addresses and local model addresses remove final slashes by reading from the end.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { normalizeShortText } from '../src/shared/short-text'

const source = readFileSync(new URL('../src/main/services/trackers/http.ts', import.meta.url), 'utf8')
const start = source.indexOf('export const trimUrl =')
const trimUrl = new Function(
  `${source
    .slice(start, source.indexOf('export interface AdfNode', start))
    .replace('export const trimUrl = (url: string): string', 'const trimUrl = (url)')}
return trimUrl`
)() as (url: string) => string

describe('slashes in tracker and local model addresses', () => {
  it('removes the same final slashes as the earlier pattern', () => {
    for (const ending of ['', '/', '///', '//x', '//x///', '/x/']) {
      const value = `http://localhost:11434${ending}`
      const expected = value.replace(/\/+$/, '')
      expect(trimUrl(value)).toBe(expected)
      expect(normalizeShortText({ model: 'local', url: ` ${value} ` })).toEqual({ model: 'local', url: expected })
    }
    expect(trimUrl('')).toBe('')
    expect(trimUrl('///')).toBe('')
    expect(normalizeShortText({ model: 'local', url: 'https://example.test///' })).toBeUndefined()
  })

  it('reads long addresses with many slashes in one pass', () => {
    const value = `http://localhost:11434${'/'.repeat(100_000)}x`
    const started = Date.now()
    expect(trimUrl(`${value}///`) === value).toBe(true)
    expect(normalizeShortText({ model: 'local', url: `${value}///` })?.url === value).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
