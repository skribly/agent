/*
 * Tests that the Agent offers the switches of the accessibility panel of the Skribly sites (@skribly/ui, site/a11y and
 * AccessibilityPanel.astro): the same names, values and order, the same classes on <html>, and that every setting of
 * the older Agent panel maps to one new switch on a real settings file, with the old values kept under
 * legacy.accessibility and nothing else lost.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as kit from '@skribly/ui/site/a11y.js'
import { strings } from '@skribly/ui/site/strings.js'
import {
  accessibilityClasses,
  COLOUR_MODES,
  DEFAULT_ACCESSIBILITY,
  forcedTheme,
  LEGACY_ACCESSIBILITY_KEYS,
  migrateAccessibility,
  migrateSettings,
  READING_OPTIONS,
  TEXT_SIZES,
  toggleOption
} from '@shared/accessibility'
import type { AccessibilitySettings, Settings } from '@shared/types'
import en from '../src/renderer/src/i18n/en.json'

vi.mock('electron', () => import('./helpers/electron'))

const read = (file: string) => fs.readFileSync(file, 'utf8')
const panel = read('node_modules/@skribly/ui/astro/AccessibilityPanel.astro')
const component = read('src/renderer/src/components/AccessibilitySettings.tsx')

const sitePanelOrder = [...panel.matchAll(/\['(\w+)', t\.(a11y\w+)\]/g)].map((m) => ({ option: m[1], key: m[2] }))
const agentRows = [...component.matchAll(/<OptionRow\s+option="(\w+)"\s+title="([^"]+)"/g)].map((m) => ({
  option: m[1],
  title: m[2]
}))
const label = (lang: 'pl' | 'en', key: string) => (strings[lang] as Record<string, string>)[key]

describe('the switches of the sites panel', () => {
  it('has the same text sizes, colour modes and reading options as the kit', () => {
    expect(TEXT_SIZES).toEqual(kit.TEXT_SIZES)
    expect(COLOUR_MODES).toEqual(kit.COLOUR_MODES)
    expect(READING_OPTIONS).toEqual(kit.READING_OPTIONS)
    expect(DEFAULT_ACCESSIBILITY).toEqual(kit.defaultSettings())
  })

  it('shows every switch of the panel, in its order', () => {
    expect(sitePanelOrder.map((o) => o.option)).toEqual([...kit.COLOUR_MODES, ...kit.READING_OPTIONS])
    expect(agentRows.map((r) => r.option)).toEqual(sitePanelOrder.map((o) => o.option))
  })

  it('names each switch as the panel does, in Polish and in English', () => {
    for (const [i, { key }] of sitePanelOrder.entries()) {
      expect(agentRows[i].title).toBe(label('pl', key))
      expect((en as Record<string, string>)[agentRows[i].title]).toBe(label('en', key))
    }
    for (const key of [
      'a11yTitle',
      'a11ySize',
      'a11ySmaller',
      'a11yLarger',
      'a11yDisplay',
      'a11yReading',
      'a11yReset'
    ]) {
      expect(component).toContain(label('pl', key))
      expect((en as Record<string, string>)[label('pl', key)]).toBe(label('en', key))
    }
  })

  it('sets on <html> exactly the classes the sites set, for every switch and size', () => {
    const cases: AccessibilitySettings[] = [
      ...kit.TEXT_SIZES.map((size) => ({ size, on: [] })),
      ...[...kit.COLOUR_MODES, ...kit.READING_OPTIONS].map((option) => ({ size: 100 as const, on: [option] }))
    ]
    for (const settings of cases) {
      const classes = accessibilityClasses(settings, false)
      const on = Object.keys(classes).filter((name) => classes[name])
      expect(on.toSorted()).toEqual(kit.settingsClasses(settings).toSorted())
    }
  })

  it('keeps one colour mode at a time, as the panel does', () => {
    let settings: AccessibilitySettings = { size: 100, on: ['links'] }
    for (const mode of kit.COLOUR_MODES) {
      settings = toggleOption(settings, mode)
      expect(settings.on).toEqual(['links', mode])
    }
  })

  it('shows the kit contrast or light theme for those two colour modes', () => {
    expect(forcedTheme({ size: 100, on: ['contrast'] })).toBe('contrast')
    expect(forcedTheme({ size: 100, on: ['light', 'links'] })).toBe('light')
    for (const option of ['grayscale', 'invert', ...kit.READING_OPTIONS] as const)
      expect(forcedTheme({ size: 100, on: [option] })).toBeUndefined()
  })
})

const OLD_TO_NEW = { highContrast: 'contrast', underlineLinks: 'links', reduceMotion: 'motion', strongFocus: 'focus' }
const flags = Object.keys(OLD_TO_NEW) as Array<keyof typeof OLD_TO_NEW>
const combinations = Array.from({ length: 2 ** flags.length }, (_, bits) =>
  Object.fromEntries(flags.map((flag, i) => [flag, Boolean(bits & (1 << i))]))
)

describe('migrateAccessibility', () => {
  it('maps each old setting to one new switch', () => {
    expect(LEGACY_ACCESSIBILITY_KEYS.toSorted()).toEqual(['textScale', ...flags].toSorted())
    for (const old of combinations)
      for (const textScale of [...kit.TEXT_SIZES, 115]) {
        const previous = { textScale, ...old }
        const after = migrateAccessibility({ accessibility: previous } as unknown as Settings)
        expect(after?.accessibility.size).toBe(textScale === 115 ? 100 : textScale)
        expect(after?.accessibility.on.toSorted()).toEqual(
          flags
            .filter((flag) => old[flag])
            .map((flag) => OLD_TO_NEW[flag])
            .toSorted()
        )
        expect(after?.legacy?.accessibility).toEqual(previous)
      }
  })

  it('treats "never chose" and "keep animations" as off, keeping them in the copy', () => {
    for (const reduceMotion of [null, false]) {
      const after = migrateAccessibility({ accessibility: { textScale: 100, reduceMotion } } as unknown as Settings)
      expect(after?.accessibility.on).toEqual([])
      expect(after?.legacy?.accessibility).toEqual({ textScale: 100, reduceMotion })
    }
  })

  it('leaves the new shape alone', () => {
    expect(migrateAccessibility({ accessibility: { size: 120, on: ['links'] } } as unknown as Settings)).toBeUndefined()
  })

  it('runs with the theme migration on the value as read, so high contrast reaches both', () => {
    const before = {
      themeMode: 'light',
      lightTheme: 'builtin:skribly-light',
      darkTheme: 'builtin:skribly-dark',
      accessibility: {
        textScale: 110,
        highContrast: true,
        reduceMotion: null,
        underlineLinks: false,
        strongFocus: true
      }
    } as unknown as Settings
    const after = migrateSettings(before)
    expect(after?.theme).toBe('contrast')
    expect(after?.accessibility).toEqual({ size: 110, on: ['contrast', 'focus'] })
    expect(after?.legacy).toEqual({
      theme: { themeMode: 'light', highContrast: true },
      accessibility: before.accessibility
    })
  })
})

describe('the settings file on first start', () => {
  let dir: string
  const file = () => path.join(dir, 'settings.json')
  const stored = () => JSON.parse(read(file()))

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-a11y-map-'))
    vi.stubEnv('SKRIBLY_DATA_DIR', dir)
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it.each(combinations.map((old) => [JSON.stringify(old), old] as const))(
    'migrates %s once and loses nothing',
    async (_name, old) => {
      const accessibility = { textScale: 130, reduceMotion: null, ...old }
      const before = { language: 'en', fontSize: 15, tourDone: true, theme: 'dark', customThemes: false, accessibility }
      fs.writeFileSync(file(), JSON.stringify(before))
      const { getSettings } = await import('../src/main/services/settings')
      const settings = getSettings()
      const on = flags.filter((flag) => old[flag]).map((flag) => OLD_TO_NEW[flag])
      expect(settings.accessibility.size).toBe(130)
      expect(settings.accessibility.on.toSorted()).toEqual(on.toSorted())
      const saved = stored()
      expect(saved.accessibility).toEqual(settings.accessibility)
      expect(saved.legacy.accessibility).toEqual(accessibility)
      expect(saved.theme).toBe(old.highContrast ? 'contrast' : 'dark')
      expect([saved.language, saved.fontSize, saved.tourDone]).toEqual(['en', 15, true])
      vi.resetModules()
      const again = await import('../src/main/services/settings')
      expect(again.getSettings().accessibility).toEqual(settings.accessibility)
      expect(stored()).toEqual(saved)
    }
  )
})
