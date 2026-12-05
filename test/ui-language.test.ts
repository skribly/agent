/*
 * Tests of the display language: choosing it, translating main process texts and rebuilding the native menus.
 */
import { describe, expect, it } from 'vitest'
import en from '../src/renderer/src/i18n/en.json'
import { appMenuTemplate, languageSubmenu } from '../src/main/menus'
import { translateText } from '../src/main/ui-text'
import { fillPlaceholders, isRtl, matchLanguage, resolveUiLanguage, SHIPPED_LANGUAGES } from '../src/shared/ui-language'

const english = new Map(Object.entries(en as Record<string, string>))
const dictionaries = (lang: string) => (lang === 'en' ? english : undefined)
const mtFor =
  (lang: string) =>
  (text: string, ...args: Array<string | number>) =>
    translateText(lang, dictionaries, text, args)

describe('resolveUiLanguage', () => {
  it('uses the stored code as it is', () => {
    expect(resolveUiLanguage('pl', 'en-US')).toBe('pl')
    expect(resolveUiLanguage('en', 'pl-PL')).toBe('en')
    expect(resolveUiLanguage('de', 'pl-PL')).toBe('de')
  })
  it('falls back to Polish when nothing is stored', () => {
    expect(resolveUiLanguage(undefined, 'en-US')).toBe('pl')
    expect(resolveUiLanguage('', 'en-US')).toBe('pl')
  })
  it('follows the system to the first installed language, by full tag and then by base language', () => {
    expect(resolveUiLanguage('system', 'pl-PL')).toBe('pl')
    expect(resolveUiLanguage('system', 'PL')).toBe('pl')
    expect(resolveUiLanguage('system', 'en-GB')).toBe('en')
    expect(resolveUiLanguage('system', 'de-DE')).toBe('de')
    expect(resolveUiLanguage('system', 'de_AT')).toBe('de')
    expect(resolveUiLanguage('system', 'pt-PT')).toBe('pt-BR')
    expect(resolveUiLanguage('system', 'zh-Hans-CN')).toBe('zh-CN')
    expect(resolveUiLanguage('system', ['nl-NL', 'ja-JP', 'en-US'])).toBe('ja')
  })
  it('falls back to English when no system language is installed', () => {
    expect(resolveUiLanguage('system', 'nl-NL')).toBe('en')
    expect(resolveUiLanguage('system', 'zh-TW')).toBe('en')
    expect(resolveUiLanguage('system', undefined)).toBe('en')
    expect(resolveUiLanguage('system', [])).toBe('en')
  })
  it('counts a user language as installed', () => {
    expect(resolveUiLanguage('system', 'nl-BE', [...SHIPPED_LANGUAGES, 'nl'])).toBe('nl')
    expect(matchLanguage('zh-HK', ['zh-CN', 'zh-TW'])).toBe('zh-TW')
  })
  it('knows the right-to-left scripts', () => {
    expect(['ar', 'he', 'fa', 'ar-EG'].map(isRtl)).toEqual([true, true, true, true])
    expect(['pl', 'en', 'ja', 'uk'].map(isRtl)).toEqual([false, false, false, false])
  })
})

describe('translateText', () => {
  it('keeps Polish as written and fills placeholders', () => {
    expect(translateText('pl', dictionaries, '{0} skończył', ['Claude'])).toBe('Claude skończył')
  })
  it('translates English from en.json', () => {
    expect(mtFor('en')('Pokaż Skribly')).toBe('Show Skribly')
    expect(mtFor('en')('{0} skończył', 'Claude')).toBe('Claude finished')
  })
  it('translates a composed text through its template', () => {
    expect(mtFor('en')('Kontener api-1 nie przechodzi health checka.')).toBe(
      'Container api-1 is failing its health check.'
    )
  })
  it('leaves an unknown text and an unknown language in Polish', () => {
    expect(mtFor('en')('Tego nie ma w słowniku')).toBe('Tego nie ma w słowniku')
    expect(mtFor('de')('Zakończ')).toBe('Zakończ')
  })
  it('leaves unmatched placeholders alone', () => {
    expect(fillPlaceholders('a {0} b {1}', ['x'])).toBe('a x b {1}')
  })
})

const labels = (items: Array<{ label?: string }>) => items.map((i) => i.label)

describe('native menus', () => {
  it('builds the application menu with a language submenu that marks the current choice', () => {
    const chosen: string[] = []
    const menu = appMenuTemplate(mtFor('en'), { platform: 'linux', language: 'system', choose: (l) => chosen.push(l) })
    expect(labels(menu)).toEqual(['File', 'Edit', 'View', 'Interface language', 'Window'])
    const sub = menu.find((m) => m.label === 'Interface language')?.submenu as Array<{
      label: string
      checked: boolean
      click: () => void
    }>
    expect(sub.map((s) => [s.label, s.checked])).toEqual([
      ['Polski', false],
      ['English', false],
      ['Deutsch', false],
      ['Español', false],
      ['Français', false],
      ['Italiano', false],
      ['Português (Brasil)', false],
      ['Українська', false],
      ['Čeština', false],
      ['日本語', false],
      ['简体中文', false],
      ['العربية', false],
      ['Follow the system', true]
    ])
    sub[1].click()
    expect(chosen).toEqual(['en'])
  })

  it('adds the macOS application menu only on darwin', () => {
    expect(appMenuTemplate(mtFor('pl'), { platform: 'darwin', language: 'pl', choose: () => undefined })[0]).toEqual({
      role: 'appMenu'
    })
    expect(appMenuTemplate(mtFor('pl'), { platform: 'win32', language: 'pl', choose: () => undefined })[0].role).toBe(
      'fileMenu'
    )
  })

  it('marks Polish when no language is stored', () => {
    const checked = languageSubmenu(mtFor('pl'), undefined, () => undefined).map((s) => s.checked)
    expect(checked[0]).toBe(true)
    expect(checked.filter(Boolean)).toHaveLength(1)
  })

  it('adds a machine translated or user language chosen elsewhere, so the menu still marks it', () => {
    const sub = languageSubmenu(mtFor('en'), 'ko', () => undefined)
    expect(sub.at(-2)).toMatchObject({ label: '한국어', checked: true })
    expect(sub.at(-1)).toMatchObject({ label: 'Follow the system', checked: false })
  })
})
