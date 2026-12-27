/*
 * Tests of the person's choices in src/shared/preferences.ts: reading stored values (an unknown value falls back field
 * by field), reset to the default, the effect of each choice that is logic (shortcut rules and matching, the panel
 * limit, the split direction, the start view, the tray rule, the default model, the notified events, the accent in the contrast
 * theme, date and number formats), the move of the agent panel width an older version kept in localStorage, and that
 * every choice is findable in Settings search and listed in the reference.
 */
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  accentShown,
  DEFAULT_PREFERENCES,
  hiddenViews,
  isDefault,
  keepsRunning,
  legacyDockWidth,
  matchesShortcut,
  modelFor,
  normalizePreferences,
  normalizeShortcut,
  notifiesOn,
  numberLocale,
  numericDate,
  numericDayMonth,
  PREFERENCE_KEYS,
  resetPatch,
  shortcutTaken,
  startView,
  tabIsFull,
  timeOptions,
  type KeyLike
} from '../src/shared/preferences'
import { SETTINGS_INDEX, searchSettings } from '../src/renderer/src/lib/settings-index'
import { setCurrent } from '../src/renderer/src/i18n/current'
import { count, day, setFormats, shortDay } from '../src/renderer/src/lib/format'

const press = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods
})

const known = (id: string) => ['home', 'agents', 'tasks', 'settings'].includes(id)
const label = (id: string) => (id === 'general' ? 'Edytor i powiadomienia' : id)

afterEach(() => {
  setFormats(DEFAULT_PREFERENCES.formats)
  setCurrent('pl', (t) => t)
})

describe('normalizePreferences', () => {
  it('gives the defaults for nothing stored', () => {
    expect(normalizePreferences(undefined)).toEqual(DEFAULT_PREFERENCES)
  })

  it('keeps known values and replaces unknown ones field by field', () => {
    const prefs = normalizePreferences({
      accent: 'violet',
      density: 'huge',
      sidebar: { docked: true, width: 'giant' },
      panels: { perTab: 40, split: 'col', dockWidth: 100 },
      shortcuts: { palette: 'mod+shift+space', dock: 'ctrl+alt+d', sidebar: 'mod+[' },
      formats: { date: 'iso', number: 'roman' },
      tray: { show: false },
      startupView: '../etc'
    })
    expect(prefs.accent).toBe('violet')
    expect(prefs.density).toBe('compact')
    expect(prefs.sidebar).toEqual({ docked: true, labels: true, width: 'normal', hidden: [] })
    expect(prefs.panels).toEqual({ perTab: 6, split: 'col', dockAtStart: 'last', dockWidth: 320 })
    expect(prefs.shortcuts.palette).toBe('mod+k')
    expect(prefs.shortcuts.dock).toBe('ctrl+alt+d')
    expect(prefs.shortcuts.sidebar).toBe('[')
    expect(prefs.formats).toEqual({ date: 'iso', time: 'auto', number: 'auto' })
    expect(prefs.tray).toEqual({ show: false, closeToTray: false })
    expect(prefs.startupView).toBe('home')
  })

  it('keeps only model names that are safe on a command line', () => {
    expect(
      normalizePreferences({ defaultModels: { claude: 'opus', codex: '--yolo', gemini: 7 } }).defaultModels
    ).toEqual({ claude: 'opus' })
  })
})

describe('resetPatch and isDefault', () => {
  it('resets a whole key or one field and leaves the other fields', () => {
    const prefs = normalizePreferences({ accent: 'green', sidebar: { docked: true, labels: false, width: 'wide' } })
    expect(isDefault(prefs, 'accent')).toBe(false)
    expect(resetPatch(prefs, 'accent')).toEqual({ accent: 'theme' })
    expect(resetPatch(prefs, 'sidebar', 'width')).toEqual({
      sidebar: { docked: true, labels: false, width: 'normal', hidden: [] }
    })
    expect(isDefault({ ...prefs, ...resetPatch(prefs, 'sidebar', 'width') }, 'sidebar', 'width')).toBe(true)
    expect(isDefault(prefs, 'sidebar', 'labels')).toBe(false)
  })

  it('returns a copy, so a later change does not touch the defaults', () => {
    const patch = resetPatch(DEFAULT_PREFERENCES, 'defaultModels')
    ;(patch.defaultModels as Record<string, string>).claude = 'opus'
    expect(DEFAULT_PREFERENCES.defaultModels).toEqual({})
  })
})

describe('shortcuts', () => {
  it('normalizes the order of modifiers and refuses a bare key where a chord is needed', () => {
    expect(normalizeShortcut('Shift+Mod+A', 'x')).toBe('mod+shift+a')
    expect(normalizeShortcut('a', 'x')).toBe('x')
    expect(normalizeShortcut('f5', 'x')).toBe('f5')
    expect(normalizeShortcut('mod+mod+a', 'x')).toBe('x')
    expect(normalizeShortcut('ctrl+b', '[', true)).toBe('[')
    expect(normalizeShortcut(']', '[', true)).toBe(']')
  })

  it('refuses a chord without mod or ctrl, the edit and window keys and a bare F key for the sidebar', () => {
    expect(normalizeShortcut('shift+a', 'x')).toBe('x')
    expect(normalizeShortcut('alt+a', 'x')).toBe('x')
    expect(normalizeShortcut('ctrl+alt+a', 'x')).toBe('ctrl+alt+a')
    for (const taken of ['mod+c', 'mod+v', 'mod+x', 'mod+z', 'mod+a', 'mod+w', 'mod+q', 'mod+shift+p', 'mod+3'])
      expect(normalizeShortcut(taken, 'x')).toBe('x')
    expect(normalizeShortcut('ctrl+c', 'x')).toBe('ctrl+c')
    expect(normalizeShortcut('f5', '[', true)).toBe('[')
  })

  it('gives each action its own chord', () => {
    const clash = normalizePreferences({ shortcuts: { palette: 'mod+j', dock: 'mod+j', inbox: 'mod+i' } }).shortcuts
    expect([clash.palette, clash.dock, clash.inbox]).toEqual(['mod+k', 'mod+shift+a', 'mod+shift+u'])
    const swap = normalizePreferences({ shortcuts: { palette: 'mod+shift+a' } }).shortcuts
    expect([swap.palette, swap.dock]).toEqual(['mod+k', 'mod+shift+a'])
    expect(shortcutTaken(DEFAULT_PREFERENCES.shortcuts, 'inbox', 'mod+k')).toBe(true)
    expect(shortcutTaken(DEFAULT_PREFERENCES.shortcuts, 'palette', 'mod+k')).toBe(false)
  })

  it('matches mod with Command on macOS and Ctrl elsewhere, and needs the exact shift and alt', () => {
    expect(matchesShortcut(press('k', { metaKey: true }), 'mod+k', true)).toBe(true)
    expect(matchesShortcut(press('k', { ctrlKey: true }), 'mod+k', false)).toBe(true)
    expect(matchesShortcut(press('K', { metaKey: true, shiftKey: true }), 'mod+k', true)).toBe(false)
    expect(matchesShortcut(press('A', { metaKey: true, shiftKey: true }), 'mod+shift+a', true)).toBe(true)
    expect(matchesShortcut(press('a', { metaKey: true, shiftKey: true, altKey: true }), 'mod+shift+a', true)).toBe(
      false
    )
    expect(matchesShortcut(press('k'), 'mod+k', false)).toBe(false)
  })

  it('tells Control from Command on macOS', () => {
    expect(matchesShortcut(press('d', { ctrlKey: true }), 'ctrl+d', true)).toBe(true)
    expect(matchesShortcut(press('d', { metaKey: true }), 'ctrl+d', true)).toBe(false)
    expect(matchesShortcut(press('d', { ctrlKey: true, metaKey: true }), 'mod+ctrl+d', true)).toBe(true)
  })

  it('moves the palette to a new chord', () => {
    const keys = normalizePreferences({ shortcuts: { palette: 'mod+shift+space' } }).shortcuts
    expect(keys.palette).toBe('mod+k')
    const moved = normalizePreferences({ shortcuts: { palette: 'mod+j' } }).shortcuts
    expect(matchesShortcut(press('j', { ctrlKey: true }), moved.palette, false)).toBe(true)
    expect(matchesShortcut(press('k', { ctrlKey: true }), moved.palette, false)).toBe(false)
  })
})

describe('effects', () => {
  it('opens a new tab when the tab holds the panels Settings allows', () => {
    expect(tabIsFull(2, 3)).toBe(false)
    expect(tabIsFull(3, 3)).toBe(true)
    expect(tabIsFull(1, 1)).toBe(true)
  })

  it('picks the start view', () => {
    expect(startView('home', 'tasks', known)).toBe('home')
    expect(startView('agents', null, known)).toBe('agents')
    expect(startView('last', 'tasks', known)).toBe('tasks')
    expect(startView('last', 'settings', known)).toBe('home')
    expect(startView('last', 'gone', known)).toBe('home')
    expect(startView('gone', 'tasks', known)).toBe('home')
  })

  it('keeps the app running after the last window only where the tray allows it', () => {
    expect(keepsRunning('darwin', { show: false, closeToTray: false })).toBe(true)
    expect(keepsRunning('win32', DEFAULT_PREFERENCES.tray)).toBe(false)
    expect(keepsRunning('linux', { show: true, closeToTray: true })).toBe(true)
    expect(keepsRunning('win32', { show: false, closeToTray: true })).toBe(false)
  })

  it('starts a new session with the default model but never overrides a chosen or resumed one', () => {
    const defaults = { claude: 'sonnet' }
    expect(modelFor('claude', undefined, false, defaults)).toBe('sonnet')
    expect(modelFor('claude', 'opus', false, defaults)).toBe('opus')
    expect(modelFor('claude', undefined, true, defaults)).toBeUndefined()
    expect(modelFor('codex', undefined, false, defaults)).toBeUndefined()
    expect(modelFor('claude', undefined, false, undefined)).toBeUndefined()
  })

  it('notifies only the events that are switched on', () => {
    expect(notifiesOn('done', DEFAULT_PREFERENCES.notifyEvents)).toBe(true)
    expect(notifiesOn('done', { blocked: true, done: false, toasts: true })).toBe(false)
    expect(notifiesOn('blocked', { blocked: true, done: false, toasts: true })).toBe(true)
    expect(notifiesOn('message', { blocked: true, done: false, toasts: true })).toBe(true)
    expect(notifiesOn('message', { blocked: false, done: true, toasts: true })).toBe(false)
  })

  it('keeps the contrast theme at its own accent', () => {
    expect(accentShown('teal', 'light')).toBe('teal')
    expect(accentShown('teal', 'contrast')).toBe('theme')
  })
})

describe('formats', () => {
  const date = new Date(2026, 11, 31, 18, 5)

  it('writes numeric dates in the chosen order', () => {
    expect(numericDate(date, 'dmy', 'en-US')).toBe('31.12.2026')
    expect(numericDate(date, 'mdy', 'pl-PL')).toBe('12/31/2026')
    expect(numericDate(date, 'iso', 'pl-PL')).toBe('2026-12-31')
    expect(numericDate(date, 'auto', 'pl-PL')).toBe(date.toLocaleDateString('pl-PL'))
    expect(numericDayMonth(date, 'iso')).toBe('12-31')
    expect(numericDayMonth(date, 'auto')).toBeUndefined()
  })

  it('maps the number style and the clock to Intl options', () => {
    expect(numberLocale('auto', 'cs')).toBe('cs')
    expect(numberLocale('comma', 'pl-PL')).toBe('en-US')
    expect(timeOptions('h12')).toEqual({ hourCycle: 'h12' })
    expect(timeOptions('auto')).toEqual({})
  })

  it('reaches the formatting helpers of the interface', () => {
    setCurrent('pl', (t) => t)
    setFormats({ date: 'iso', time: 'auto', number: 'comma' })
    expect(count(1234567)).toBe('1,234,567')
    expect(day(date)).toBe('2026-12-31')
    expect(shortDay('2026-12-31')).toBe('12-31')
  })
})

describe('the agent panel width of an older version', () => {
  const d = DEFAULT_PREFERENCES.panels.dockWidth
  it('moves once into the setting while the setting is still the default', () => {
    expect(legacyDockWidth('520', d)).toBe(520)
    expect(legacyDockWidth('9999', d)).toBe(760)
    expect(legacyDockWidth('100', d)).toBe(320)
    expect(legacyDockWidth(String(d), d)).toBeUndefined()
    expect(legacyDockWidth('520', d + 40)).toBeUndefined()
    for (const raw of [null, '', ' ', 'wide', 'NaN']) expect(legacyDockWidth(raw, d)).toBeUndefined()
  })
})

describe('Settings search and reference', () => {
  const doc = fs.readFileSync(path.resolve(__dirname, '../.docs/reference/settings.md'), 'utf8')
  const paths = PREFERENCE_KEYS.flatMap((key) => {
    const value = DEFAULT_PREFERENCES[key]
    return value && typeof value === 'object' && Object.keys(value).length
      ? Object.keys(value).map((field) => `${key}.${field}`)
      : [key]
  })

  it('lists every choice in the search index and the reference page', () => {
    const indexed = new Set(SETTINGS_INDEX.map((e) => e.key))
    for (const p of paths) {
      expect(indexed.has(p) ? p : `not indexed: ${p}`).toBe(p)
      expect(doc.includes(`\`${p}\``) ? p : `not documented: ${p}`).toBe(p)
    }
  })

  it('finds a setting by its Polish title without diacritics, its key or its section', () => {
    expect(searchSettings('zasobniku', label).map((e) => e.key)).toContain('tray.show')
    expect(searchSettings('gestosc', label).map((e) => e.key)).toEqual(['density'])
    expect(searchSettings('formats.date', label).map((e) => e.key)).toEqual(['formats.date'])
    expect(searchSettings('', label)).toEqual([])
  })
})

describe('hidden sidebar views', () => {
  it('keeps known view ids, drops home, settings, duplicates and junk', async () => {
    expect(hiddenViews(['docker', 'home', 'settings', 'docker', 'Bad', 3, 'plan'])).toEqual(['docker', 'plan'])
    expect(hiddenViews('docker')).toEqual([])
    expect(normalizePreferences({}).sidebar.hidden).toEqual([])
    expect(normalizePreferences({ sidebar: { hidden: ['browser', 'settings'] } }).sidebar.hidden).toEqual(['browser'])
  })
})
