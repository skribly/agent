/*
 * Keeps the English dictionary and the code in step.
 *
 * en.json is keyed by the Polish sentence, so editing a Polish string in the code silently orphans its English
 * text. This test fails when a Polish interface string found in the renderer or in the main process (mt() calls and
 * Polish new Error() messages) has no en.json entry, and when an en.json key is no longer used by any source file.
 *
 * The gaps that exist today are listed in test/i18n-allowlist.json with a count. An entry is removed from the list
 * as soon as it is fixed (a stale entry fails the test), and the list may never grow: MAX_MISSING and MAX_UNUSED
 * below are ceilings that are only ever lowered. Fix a gap by adding the English text or by deleting the dead key.
 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import allowlist from './i18n-allowlist.json'
import { missingFrom, readDictionary, scanMain, scanRenderer, unusedKeys } from '../scripts/lib/i18n-scan.mjs'

const MAX_MISSING = 0
const MAX_UNUSED = 86

const root = path.resolve(__dirname, '..')
const dict = readDictionary(root)
const found = new Map([...scanRenderer(root).found, ...scanMain(root).found])
const missing = missingFrom(found, dict)
const unused = unusedKeys(root, dict)

const diff = (actual: string[], allowed: string[]) => ({
  fresh: actual.filter((k) => !allowed.includes(k)),
  stale: allowed.filter((k) => !actual.includes(k))
})

describe('i18n coverage', () => {
  it('finds a believable number of strings', () => {
    expect(found.size).toBeGreaterThan(1000)
    expect(Object.keys(dict).length).toBeGreaterThan(1000)
  })

  it('has an English entry for every Polish interface string', () => {
    const { fresh, stale } = diff(missing, allowlist.missing.keys)
    expect(fresh, 'Polish strings without an entry in en.json').toEqual([])
    expect(stale, 'allowlist entries that are fixed now: remove them from test/i18n-allowlist.json').toEqual([])
  })

  it('has no en.json key that the code does not use', () => {
    const { fresh, stale } = diff(unused, allowlist.unused.keys)
    expect(fresh, 'en.json keys that no source file uses: the Polish text was probably edited').toEqual([])
    expect(stale, 'allowlist entries that are fixed now: remove them from test/i18n-allowlist.json').toEqual([])
  })

  it('keeps the allowlist counted and shrinking', () => {
    expect(allowlist.missing.count).toBe(allowlist.missing.keys.length)
    expect(allowlist.unused.count).toBe(allowlist.unused.keys.length)
    expect(allowlist.missing.keys.length).toBeLessThanOrEqual(MAX_MISSING)
    expect(allowlist.unused.keys.length).toBeLessThanOrEqual(MAX_UNUSED)
  })

  it('has an English text for every main process mt() call', () => {
    const calls = [...scanMain(root).found.keys()].filter((k) => !k.includes('${'))
    expect(calls.length).toBeGreaterThan(10)
    expect(calls.filter((k) => !(k in dict))).toEqual([])
  })
})
