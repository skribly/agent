/*
 * "Translate the Agent": a user language without a build. Templates are exported as JSON and PO and read back; a
 * valid user file imports, a broken one is refused with the list of its problems, and the main process keeps only
 * checked texts in the data folder (user-languages.json), outside the app bundle. A missing text falls back to
 * English, in the main process (tray, menus) and through the dictionary chain the renderer uses.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  checkTranslation,
  hasErrors,
  languagePo,
  languageTemplate,
  LANGUAGE_FILE_FORMAT,
  parseLanguageFile,
  parsePo
} from '../src/shared/i18n-check'
import { lookupIn } from '../src/renderer/src/i18n/lookup'
import { translateText } from '../src/main/ui-text'
import en from '../src/renderer/src/i18n/en.json'

vi.mock('electron', () => import('./helpers/electron'))

const source = en as Record<string, string>
const keys = Object.keys(source)
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-langs-'))

beforeAll(() => {
  process.env.SKRIBLY_DATA_DIR = dataDir
})
afterAll(() => {
  delete process.env.SKRIBLY_DATA_DIR
  fs.rmSync(dataDir, { recursive: true, force: true })
})

describe('templates', () => {
  it('exports a JSON template with every key, empty texts and the English beside', () => {
    const file = JSON.parse(languageTemplate(source, 'eo', 'Esperanto', { [keys[20]]: 'Saluton' }))
    expect(file.format).toBe(LANGUAGE_FILE_FORMAT)
    expect(Object.keys(file.strings)).toEqual(keys)
    expect(file.strings[keys[20]]).toBe('Saluton')
    expect(file.strings[keys[21]]).toBe('')
    expect(file.english[keys[21]]).toBe(source[keys[21]])
    const back = parseLanguageFile(JSON.stringify(file), 'skribly-agent-eo.json')
    expect(back).toMatchObject({ code: 'eo', name: 'Esperanto' })
    expect(checkTranslation(source, back.strings, 'eo')).toMatchObject({ translated: 1, total: keys.length })
  })

  it('round-trips a PO file with quotes, new lines and a fuzzy entry', () => {
    const tricky = keys.find((k) => k.includes('„') || k.includes('"')) ?? keys[3]
    const po = languagePo(source, 'eo', 'Esperanto', { [tricky]: 'Teksto kun "citiloj"\nkaj linio', [keys[5]]: 'Kvin' })
    expect(po).toContain('Language: eo')
    expect(po).toContain(`#. ${source[keys[5]].replace(/\n/g, ' ')}`)
    const parsed = parsePo(po)
    expect(parsed.code).toBe('eo')
    expect(parsed.name).toBe('Esperanto')
    expect(parsed.strings).toEqual({ [tricky]: 'Teksto kun "citiloj"\nkaj linio', [keys[5]]: 'Kvin' })
    const fuzzy = po.replace(`msgid ${JSON.stringify(keys[5])}`, `#, fuzzy\nmsgid ${JSON.stringify(keys[5])}`)
    expect(parsePo(fuzzy).strings[keys[5]]).toBeUndefined()
  })

  it('reads a plain map of texts, the format of a shipped file', () => {
    expect(parseLanguageFile(JSON.stringify({ [keys[1]]: 'x' }))).toEqual({ strings: { [keys[1]]: 'x' } })
  })
})

describe('import of a user file', () => {
  it('accepts a valid partial file and counts what is translated', () => {
    const file = JSON.stringify({
      format: LANGUAGE_FILE_FORMAT,
      code: 'eo',
      name: 'Esperanto',
      strings: { [keys[30]]: 'Bone' }
    })
    const parsed = parseLanguageFile(file, 'eo.json')
    const check = checkTranslation(source, parsed.strings, 'eo')
    expect(hasErrors(check)).toBe(false)
    expect(check.translated).toBe(1)
    expect(check.missing.length).toBe(keys.length - 1)
  })

  it('refuses a broken file with a clear list of problems', () => {
    const withPlaceholder = keys.find((k) => k.includes('{0}')) as string
    const strings = { [withPlaceholder]: 'sen loko', 'Nieznany tekst': 'Nekonata', [keys[2]]: 7 }
    const check = checkTranslation(source, strings, 'eo')
    expect(hasErrors(check)).toBe(true)
    expect(check.problems.map((p) => [p.kind, p.severity])).toEqual(
      expect.arrayContaining([
        ['placeholders', 'error'],
        ['extra', 'warning'],
        ['type', 'error']
      ])
    )
    expect(() => parseLanguageFile('{ not json', 'x.json')).toThrow(/not valid JSON/)
    expect(() => parseLanguageFile('msgid "a"\nmsgstr[0] "b"', 'x.po')).toThrow(/unsupported PO line/)
  })
})

describe('user languages in the data folder', () => {
  it('saves only checked texts, outside the app bundle, and deletes them again', async () => {
    const { saveUserLanguage, userLanguages, deleteUserLanguage } = await import('../src/main/services/user-languages')
    const saved = saveUserLanguage({
      code: 'eo',
      name: 'Esperanto',
      strings: { [keys[30]]: 'Bone', 'Nieznany tekst': 'Nekonata' },
      updated: '',
      from: 'file'
    })
    expect(saved.strings).toEqual({ [keys[30]]: 'Bone' })
    expect(fs.existsSync(path.join(dataDir, 'user-languages.json'))).toBe(true)
    expect(userLanguages().map((l) => l.code)).toEqual(['eo'])
    const withPlaceholder = keys.find((k) => k.includes('{0}')) as string
    expect(() =>
      saveUserLanguage({ code: 'eo', name: 'x', strings: { [withPlaceholder]: 'nothing' }, updated: '', from: 'file' })
    ).toThrow(/błędy/)
    expect(() => saveUserLanguage({ code: '../x', name: 'x', strings: {}, updated: '', from: 'new' })).toThrow(
      /kod języka/
    )
    deleteUserLanguage('eo')
    expect(userLanguages()).toEqual([])
  })
})

describe('fallback to English', () => {
  const user = { [keys[30]]: 'Bone' }
  const chain = new Map(Object.entries({ ...source, ...user }))

  it('shows the user text where there is one and English for the rest', () => {
    expect(lookupIn(chain, keys[30])).toBe('Bone')
    expect(lookupIn(chain, 'Zapisz')).toBe(source['Zapisz'])
    expect(translateText('eo', () => chain, 'Zapisz')).toBe(source['Zapisz'])
    expect(translateText('eo', () => chain, keys[30])).toBe('Bone')
  })
})
