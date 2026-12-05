/*
 * Tests the move from themeMode plus accessibility.highContrast to the one theme setting with the four sk-theme values
 * of @skribly/ui: every old combination, the copy of the old values under legacy.theme, the imported-theme layer for a
 * person who had chosen an imported theme, no other setting lost, and a single run on a real settings file.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THEME_MODES } from '@skribly/ui/theme'
import { DEFAULT_ACCESSIBILITY } from '@shared/accessibility'
import { isThemeChoice, migrateThemeSetting, resolveTheme, THEME_CHOICES } from '@shared/themes'
import type { Settings } from '@shared/types'
import { must } from './helpers/must'

vi.mock('electron', () => import('./helpers/electron'))

const OLD_MODES = ['system', 'light', 'dark', undefined, 'sepia'] as const
const OLD_CONTRAST = [true, false, undefined] as const

const expected = (mode: unknown, highContrast: unknown) =>
  highContrast === true ? 'contrast' : mode === 'light' || mode === 'dark' ? mode : 'system'

const oldFile = (mode: unknown, highContrast: unknown): Record<string, unknown> => ({
  language: 'en',
  ...(mode === undefined ? {} : { themeMode: mode }),
  lightTheme: 'builtin:skribly-light',
  darkTheme: 'builtin:skribly-dark',
  fontSize: 15,
  tourDone: true,
  accessibility: {
    textScale: 120,
    ...(highContrast === undefined ? {} : { highContrast }),
    reduceMotion: true,
    underlineLinks: true,
    strongFocus: false
  }
})

describe('the four theme values', () => {
  it('are the sk-theme values of @skribly/ui', () => {
    expect([...THEME_CHOICES].toSorted()).toEqual([...THEME_MODES].toSorted())
    for (const mode of THEME_MODES) expect(isThemeChoice(mode)).toBe(true)
    expect(isThemeChoice('hc')).toBe(false)
  })

  it('resolve system from the colour scheme and the contrast preference', () => {
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false, true)).toBe('contrast')
    expect(resolveTheme('light', true, true)).toBe('light')
    expect(resolveTheme('contrast', false)).toBe('contrast')
  })
})

describe('migrateThemeSetting', () => {
  const cases = OLD_MODES.flatMap((mode) =>
    OLD_CONTRAST.map((highContrast) => [String(mode), String(highContrast), mode, highContrast] as const)
  ).filter(([, , mode, highContrast]) => mode !== undefined || highContrast !== undefined)

  it.each(cases)('themeMode %s with highContrast %s', (_m, _h, mode, highContrast) => {
    const before = oldFile(mode, highContrast) as unknown as Settings
    const after = must(migrateThemeSetting(before))
    expect(after.theme).toBe(expected(mode, highContrast))
    expect(after).not.toHaveProperty('themeMode')
    expect(after.accessibility).not.toHaveProperty('highContrast')
    expect(after.legacy?.theme).toEqual({ themeMode: mode, highContrast })
    expect(after.customThemes).toBe(false)
    expect(after.accessibility).toEqual({
      textScale: 120,
      reduceMotion: true,
      underlineLinks: true,
      strongFocus: false
    })
    for (const key of ['language', 'lightTheme', 'darkTheme', 'fontSize', 'tourDone'] as const)
      expect(after[key]).toEqual(before[key])
  })

  it('leaves settings that are already migrated alone', () => {
    const current = { theme: 'dark', customThemes: false, accessibility: DEFAULT_ACCESSIBILITY } as unknown as Settings
    expect(migrateThemeSetting(current)).toBeUndefined()
  })

  it('turns the imported-theme layer on for a person who had chosen an imported theme', () => {
    for (const key of ['lightTheme', 'darkTheme']) {
      const before = { ...oldFile('dark', false), [key]: 'vscode:dracula' } as unknown as Settings
      const after = must(migrateThemeSetting(before))
      expect(after.customThemes).toBe(true)
      expect(after[key as 'lightTheme' | 'darkTheme']).toBe('vscode:dracula')
    }
    const legacyName = { ...oldFile('light', false), lightTheme: 'builtin:skryba-light' } as unknown as Settings
    expect(must(migrateThemeSetting(legacyName)).customThemes).toBe(false)
  })

  it('takes the choice an older build wrote last over a theme value already present', () => {
    const downgraded = { ...oldFile('light', false), theme: 'dark' } as unknown as Settings
    expect(must(migrateThemeSetting(downgraded)).theme).toBe('light')
  })

  it('keeps a theme value already present when no themeMode comes with a stray highContrast', () => {
    const base = { theme: 'dark', accessibility: { highContrast: false } } as unknown as Settings
    expect(must(migrateThemeSetting(base)).theme).toBe('dark')
    const on = { theme: 'dark', accessibility: { highContrast: true } } as unknown as Settings
    expect(must(migrateThemeSetting(on)).theme).toBe('contrast')
  })

  it('keeps other legacy copies', () => {
    const before = { ...oldFile('dark', true), legacy: { other: 1 } } as unknown as Settings
    expect(must(migrateThemeSetting(before)).legacy).toEqual({
      other: 1,
      theme: { themeMode: 'dark', highContrast: true }
    })
  })
})

describe('the settings file on first start', () => {
  let dir: string
  const file = () => path.join(dir, 'settings.json')
  const stored = () => JSON.parse(fs.readFileSync(file(), 'utf8'))

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-theme-'))
    vi.stubEnv('SKRIBLY_DATA_DIR', dir)
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it.each(OLD_MODES.filter((m) => m !== undefined).flatMap((m) => OLD_CONTRAST.map((h) => [m, String(h), h] as const)))(
    'migrates themeMode %s with highContrast %s once and writes it back',
    async (mode, _h, highContrast) => {
      fs.writeFileSync(file(), JSON.stringify(oldFile(mode, highContrast)))
      const { getSettings } = await import('../src/main/services/settings')
      const settings = getSettings()
      expect(settings.theme).toBe(expected(mode, highContrast))
      const saved = stored()
      expect(saved.theme).toBe(expected(mode, highContrast))
      expect(saved).not.toHaveProperty('themeMode')
      expect(saved.accessibility).not.toHaveProperty('highContrast')
      expect(saved.legacy.theme).toEqual(
        highContrast === undefined ? { themeMode: mode } : { themeMode: mode, highContrast }
      )
      expect(saved.fontSize).toBe(15)
      expect(saved.language).toBe('en')
      expect(saved.accessibility.size).toBe(120)
      fs.writeFileSync(file(), JSON.stringify(saved))
      vi.resetModules()
      const again = await import('../src/main/services/settings')
      expect(again.getSettings().theme).toBe(expected(mode, highContrast))
      expect(stored()).toEqual(saved)
    }
  )

  it('gives a new person the system theme with the imported layer off and nothing to migrate', async () => {
    const { getSettings } = await import('../src/main/services/settings')
    const settings = getSettings()
    expect(settings.theme).toBe('system')
    expect(settings.customThemes).toBe(false)
    expect(settings.legacy).toBeUndefined()
    expect(fs.existsSync(file())).toBe(false)
  })

  it('stores a new choice and repairs an unknown one', async () => {
    const { getSettings, setSettings } = await import('../src/main/services/settings')
    setSettings({ theme: 'contrast' })
    expect(stored().theme).toBe('contrast')
    setSettings({ theme: 'sepia' as Settings['theme'] })
    expect(getSettings().theme).toBe('system')
  })
})
