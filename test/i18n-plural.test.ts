/*
 * Plural forms through Intl.PluralRules: Polish picks one of the three forms of the code, other languages read the
 * ICU plural message of their file. Polish, Czech and Arabic have more than two forms, so they are tested number by
 * number, and plural() of format.ts is tested end to end with the current language and its dictionary.
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  formatPlural,
  isPluralKey,
  parsePlural,
  pluralKey,
  polishPlural,
  requiredCategories
} from '../src/shared/i18n-plural'
import { setCurrent } from '../src/renderer/src/i18n/current'
import { plural } from '../src/renderer/src/lib/format'
import ar from '../src/renderer/src/i18n/locales/ar.json'
import cs from '../src/renderer/src/i18n/locales/cs.json'

const form = (n: number) => polishPlural(n, 'plik', 'pliki', 'plików')
const word = (n: number) => plural(n, 'plik', 'pliki', 'plików').replace(String(n), '').trim()
const as = (lang: string, dict: Record<string, string>) =>
  setCurrent(
    lang,
    (t) => dict[t] ?? t,
    (k) => dict[k]
  )
const czech = '{n, plural, one {# soubor} few {# soubory} other {# souborů}}'
const arabic = '{n, plural, zero {لا ملفات} one {ملف واحد} two {ملفان} few {# ملفات} many {# ملفًا} other {# ملف}}'

describe('plural rules', () => {
  it('knows how many forms each language needs', () => {
    expect(requiredCategories('pl')).toEqual(['one', 'few', 'many', 'other'])
    expect(requiredCategories('cs')).toEqual(['one', 'few', 'other'])
    expect(requiredCategories('ar')).toEqual(['zero', 'one', 'two', 'few', 'many', 'other'])
    expect(requiredCategories('uk')).toEqual(['one', 'few', 'many', 'other'])
    expect(requiredCategories('de')).toEqual(['one', 'other'])
    expect(requiredCategories('ja')).toEqual(['other'])
  })

  it('inflects Polish: 1 plik, 2 pliki, 5 plików, 12 plików, 22 pliki', () => {
    expect([1, 2, 4, 5, 12, 21, 22, 25, 112, 0].map(form)).toEqual([
      'plik',
      'pliki',
      'pliki',
      'plików',
      'plików',
      'plików',
      'pliki',
      'plików',
      'plików',
      'plików'
    ])
  })

  it('inflects Czech: 1 soubor, 2 soubory, 5 souborů', () => {
    expect([1, 2, 4, 5, 0, 11].map((n) => formatPlural(czech, n, 'cs'))).toEqual([
      '1 soubor',
      '2 soubory',
      '4 soubory',
      '5 souborů',
      '0 souborů',
      '11 souborů'
    ])
  })

  it('inflects Arabic in all six forms', () => {
    expect([0, 1, 2, 3, 10, 11, 99, 100, 102].map((n) => formatPlural(arabic, n, 'ar'))).toEqual([
      'لا ملفات',
      'ملف واحد',
      'ملفان',
      '3 ملفات',
      '10 ملفات',
      '11 ملفًا',
      '99 ملفًا',
      '100 ملف',
      '102 ملف'
    ])
  })

  it('prefers an exact match, formats the number and falls back to other', () => {
    expect(formatPlural('{count, plural, =0 {none} one {# file} other {# files}}', 0, 'en')).toBe('none')
    expect(formatPlural('{n, plural, one {# file} other {# files}}', 1200, 'en', (n) => n.toLocaleString('en'))).toBe(
      '1,200 files'
    )
    expect(formatPlural('{n, plural, other {# 件}}', 3, 'ja')).toBe('3 件')
  })

  it('parses only ICU plural messages and keys of three forms', () => {
    expect(parsePlural('{n, plural, one {a {b}} other {c}}')).toEqual({ one: 'a {b}', other: 'c' })
    expect(parsePlural('{n, plural, one {a}}')).toBeNull()
    expect(parsePlural('plain text')).toBeNull()
    expect(pluralKey('plik', 'pliki', 'plików')).toBe('plik|pliki|plików')
    expect(isPluralKey('plik|pliki|plików')).toBe(true)
    expect(isPluralKey('${t.next ||')).toBe(false)
    expect(isPluralKey('a | b')).toBe(false)
    expect(isPluralKey('curl … | sh, wget … | bash')).toBe(false)
    expect(isPluralKey('adres e-mail|adresy e-mail|adresów e-mail')).toBe(true)
  })
})

describe('plural() of the interface', () => {
  afterEach(() => setCurrent('pl', (t) => t))

  it('uses the shipped Czech and Arabic messages', () => {
    as('cs', cs)
    expect(new Set([word(1), word(2), word(5)]).size).toBe(3)
    expect(word(3)).toBe(word(2))
    expect(word(11)).toBe(word(5))
    as('ar', ar)
    const two = plural(2, 'plik', 'pliki', 'plików')
    expect(two).not.toContain('2')
    expect(plural(11, 'plik', 'pliki', 'plików')).toContain('11')
  })

  it('keeps Polish inflection in Polish', () => {
    expect(plural(3, 'sesja', 'sesje', 'sesji')).toBe('3 sesje')
    expect(plural(5, 'sesja', 'sesje', 'sesji')).toBe('5 sesji')
  })

  it('falls back to the singular and plural words when a language has no plural message', () => {
    as('xx', { sesja: 'session', sesji: 'sessions' })
    expect(plural(1, 'sesja', 'sesje', 'sesji')).toBe('1 session')
    expect(plural(4, 'sesja', 'sesje', 'sesji')).toBe('4 sessions')
  })
})
