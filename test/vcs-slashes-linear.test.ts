/*
 * Git instance addresses remove final slashes by reading from the end.
 */
import { describe, expect, it } from 'vitest'
import { normalizeInstanceUrl, trimSlash } from '../src/shared/vcs'

describe('slashes in Git instance addresses', () => {
  it('removes the same final slashes as the earlier pattern', () => {
    const values = ['', '   ', '  https://api.github.com///  ']
    let level = ['']
    for (let count = 0; count < 5; count += 1) {
      level = level.flatMap((text) => ['/', 'a', ' '].map((part) => text + part))
      values.push(...level)
    }
    for (const value of values) expect(trimSlash(value)).toBe(value.trim().replace(/\/+$/, ''))
    expect(normalizeInstanceUrl('github', '  https://api.github.com///  ')).toBe('https://github.com')
    expect(normalizeInstanceUrl('gitlab', '///')).toBe('https://gitlab.com')
  })

  it('reads a long instance address with many slashes in one pass', () => {
    const value = `https://example.test${'/'.repeat(100_000)}x`
    const started = Date.now()
    expect(trimSlash(` ${value}/// `) === value).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
