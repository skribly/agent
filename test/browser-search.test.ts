/*
 * Tests the address field of the browser view: addresses stay addresses with every engine, other text goes to the
 * chosen search engine, and an unknown stored engine falls back to the default.
 */
import { describe, expect, it } from 'vitest'
import { browserAddress, engineName, SEARCH_ENGINES } from '../src/shared/browser-search'
import { normalizePreferences } from '../src/shared/preferences'

describe('browserAddress', () => {
  it('opens addresses as they are with every engine', () => {
    for (const engine of SEARCH_ENGINES) {
      expect(browserAddress('  ', engine)).toBe('about:blank')
      expect(browserAddress('https://a.test/x?y=1', engine)).toBe('https://a.test/x?y=1')
      expect(browserAddress('localhost:3000/a', engine)).toBe('http://localhost:3000/a')
      expect(browserAddress('example.com', engine)).toBe('https://example.com')
    }
  })

  it('searches for other text in the chosen engine', () => {
    expect(browserAddress('a b&c', 'duckduckgo')).toBe('https://duckduckgo.com/?q=a%20b%26c')
    expect(browserAddress('a b&c', 'google')).toBe('https://www.google.com/search?q=a%20b%26c')
    const urls = SEARCH_ENGINES.map((engine) => new URL(browserAddress('żółw #1', engine)))
    for (const url of urls) expect([...url.searchParams.values()]).toEqual(['żółw #1'])
    expect(new Set(urls.map((url) => url.host)).size).toBe(SEARCH_ENGINES.length)
    expect(new Set(SEARCH_ENGINES.map(engineName)).size).toBe(SEARCH_ENGINES.length)
  })
})

describe('the setting', () => {
  it('keeps a known engine and falls back for anything else', () => {
    expect(normalizePreferences({ searchEngine: 'brave' }).searchEngine).toBe('brave')
    for (const bad of ['altavista', 'toString', 7, null, undefined])
      expect(normalizePreferences({ searchEngine: bad }).searchEngine).toBe('duckduckgo')
  })
})
