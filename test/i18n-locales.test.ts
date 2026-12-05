/*
 * The check every shipped translation passes, and proof that the check catches a broken file.
 *
 * Each file in src/renderer/src/i18n/locales has exactly the keys of en.json (the Polish texts of the code), no empty
 * value, the same placeholders {0} {1} per key and, for a counted noun, an ICU plural message with every category the
 * language needs. en.json itself keeps the placeholders of its keys. The list of shipped languages, the files and the
 * loader map agree. Planted broken copies of a real file (a lost key, an extra key, a changed placeholder, an empty
 * value, a plural without a Czech or Arabic form) must each be reported, so a passing run means something.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkTranslation, hasErrors } from '../src/shared/i18n-check'
import { isPluralKey } from '../src/shared/i18n-plural'
import { SHIPPED_LANGUAGES } from '../src/shared/ui-language'
import en from '../src/renderer/src/i18n/en.json'
import { LOCALE_LOADERS } from '../src/renderer/src/i18n/locales'

const source = en as Record<string, string>
const dir = path.resolve(__dirname, '../src/renderer/src/i18n/locales')
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''))
const read = (code: string): Record<string, string> =>
  JSON.parse(fs.readFileSync(path.join(dir, `${code}.json`), 'utf8'))
const summary = (code: string, file: unknown) =>
  checkTranslation(source, file, code, { complete: true }).problems.map(
    (p) => `${p.kind} ${p.key ?? ''} ${p.detail ?? ''}`
  )

describe('shipped translations', () => {
  it('ships a file and a loader for every installed language but Polish', () => {
    const expected = SHIPPED_LANGUAGES.filter((c) => c !== 'pl' && c !== 'en').toSorted()
    expect(files.toSorted()).toEqual(expected)
    expect(Object.keys(LOCALE_LOADERS).toSorted()).toEqual([...expected, 'en'].toSorted())
    expect(files.length).toBeGreaterThanOrEqual(10)
  })

  it('keeps the placeholders of every key in en.json and gives each counted noun a plural message', () => {
    expect(summary('en', source)).toEqual([])
    expect(Object.keys(source).filter(isPluralKey).length).toBeGreaterThanOrEqual(15)
  })

  it.each(files)('%s has every key, no extra key, the same placeholders and full plurals', (code) => {
    expect(summary(code, read(code))).toEqual([])
  })
})

describe('the check catches a broken file', () => {
  const good = read('cs')
  const keys = Object.keys(source)
  const withPlaceholder = keys.find((k) => /\{0\}/.test(k) && !isPluralKey(k)) as string
  const pluralKey = keys.find(isPluralKey) as string

  it('passes the real file before it is broken', () => {
    expect(hasErrors(checkTranslation(source, good, 'cs', { complete: true }))).toBe(false)
  })

  it('reports a lost key, an extra key, an empty value and a changed placeholder', () => {
    const broken: Record<string, unknown> = { ...good, 'Ten klucz nie istnieje': 'Navíc' }
    delete broken[keys[40]]
    broken[keys[41]] = '  '
    broken[withPlaceholder] = String(good[withPlaceholder]).replace('{0}', '{7}')
    broken[keys[42]] = 42
    const kinds = checkTranslation(source, broken, 'cs', { complete: true }).problems.map((p) => [p.kind, p.key])
    expect(kinds).toEqual(
      expect.arrayContaining([
        ['extra', 'Ten klucz nie istnieje'],
        ['missing', keys[40]],
        ['empty', keys[41]],
        ['placeholders', withPlaceholder],
        ['type', keys[42]]
      ])
    )
  })

  it('reports a plural message without the forms Czech and Arabic need', () => {
    const czech = checkTranslation(source, { ...good, [pluralKey]: '{n, plural, one {# den} other {# dní}}' }, 'cs', {
      complete: true
    })
    expect(czech.problems).toEqual([expect.objectContaining({ kind: 'plural', key: pluralKey, detail: 'needs few' })])
    const arabic = checkTranslation(
      source,
      { ...read('ar'), [pluralKey]: '{n, plural, one {يوم} other {# يوم}}' },
      'ar',
      {
        complete: true
      }
    )
    expect(arabic.problems[0]).toMatchObject({ kind: 'plural', detail: 'needs zero, two, few, many' })
    const garbage = checkTranslation(source, { ...good, [pluralKey]: '# dní' }, 'cs', { complete: true })
    expect(garbage.problems[0]).toMatchObject({ kind: 'plural', detail: 'not an ICU plural message' })
  })

  it('rejects something that is not an object of texts', () => {
    expect(checkTranslation(source, ['a'], 'cs').problems[0].kind).toBe('format')
    expect(checkTranslation(source, null, 'cs').problems[0].kind).toBe('format')
  })
})
