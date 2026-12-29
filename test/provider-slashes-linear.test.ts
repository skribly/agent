/*
 * Provider addresses remove final slashes by reading from the end.
 */
import { describe, expect, it } from 'vitest'
import { validateProvider } from '../src/shared/opencode-provider'

const provider = (baseUrl: string) =>
  validateProvider({ id: 'local', name: 'Local', baseUrl, apiKeyEnv: '', models: ['model'] })

describe('slashes in provider addresses', () => {
  it('removes the same final slashes as the earlier pattern and keeps the checks', () => {
    for (const ending of ['', '/', '///', '//x', '//x///', '/x/', '\\', '/x\\']) {
      const value = `  https://example.test${ending}  `
      const expected = new URL(value.trim().replace(/\/+$/, '')).href.replace(/\/+$/, '')
      expect(provider(value).baseUrl).toBe(expected)
    }
    expect(() => provider('http://example.test///')).toThrow('Adres API musi zaczynać się od https://')
  })

  it('reads a long provider address with many slashes in one pass', () => {
    const value = `https://example.test${'/'.repeat(100_000)}x`
    const started = Date.now()
    expect(provider(`${value}///`).baseUrl === value).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
