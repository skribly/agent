/*
 * This test file verifies accessibility setting normalization, text size, motion, root classes, contrast and persistence.
 * It protects shared accessibility helpers and their renderer-facing configuration.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  accessibilityClasses,
  DEFAULT_ACCESSIBILITY,
  normalizeAccessibility,
  stepSize,
  TEXT_SIZES
} from '@shared/accessibility'
import { BUILTIN_THEMES, contrast, highContrastVars, themeToVars } from '@shared/themes'
import type { ThemeData } from '@shared/types'
import en from '../src/renderer/src/i18n/en.json'

vi.mock('electron', () => import('./helpers/electron'))

const SURFACES = ['--bg', '--side', '--activity', '--panel', '--elev', '--input', '--hover']
const worst = (vars: Record<string, string>, token: string) =>
  Math.min(...SURFACES.map((s) => contrast(vars[token], vars[s])))

describe('normalizeAccessibility', () => {
  it('returns the defaults for anything that is not an object', () => {
    for (const raw of [undefined, null, 'x', 42, []]) expect(normalizeAccessibility(raw)).toEqual(DEFAULT_ACCESSIBILITY)
  })

  it('keeps valid values and replaces invalid ones field by field', () => {
    expect(normalizeAccessibility({ size: 120, on: ['links', 'focus'] })).toEqual({ size: 120, on: ['links', 'focus'] })
    expect(normalizeAccessibility({ size: 115, on: ['focus', 'sepia', 3], stale: 1 })).toEqual({
      ...DEFAULT_ACCESSIBILITY,
      on: ['focus']
    })
  })

  it('keeps one colour mode only, the first one stored', () => {
    expect(normalizeAccessibility({ size: 100, on: ['invert', 'links', 'grayscale'] }).on).toEqual(['invert', 'links'])
  })
})

const at = (size: number) => ({ ...DEFAULT_ACCESSIBILITY, size }) as typeof DEFAULT_ACCESSIBILITY

describe('stepSize', () => {
  it('walks the sizes and stops at both ends', () => {
    expect(stepSize(at(100), 1).size).toBe(110)
    expect(stepSize(at(130), -1).size).toBe(120)
    expect(stepSize(at(100), -1).size).toBe(100)
    expect(stepSize(at(140), 1).size).toBe(140)
  })
})

describe('reduce motion', () => {
  it('follows the system, and the switch adds to it', () => {
    const off = DEFAULT_ACCESSIBILITY
    const on = { ...off, on: ['motion' as const] }
    expect(accessibilityClasses(off, true)['a11y-reduce-motion']).toBe(true)
    expect(accessibilityClasses(off, false)['a11y-reduce-motion']).toBe(false)
    expect(accessibilityClasses(on, false)['a11y-reduce-motion']).toBe(true)
    expect(accessibilityClasses(on, false)['sk-a11y-motion']).toBe(true)
  })
})

describe('root classes', () => {
  it('are all off by default', () => {
    expect(Object.values(accessibilityClasses(DEFAULT_ACCESSIBILITY, false)).every((on) => !on)).toBe(true)
  })

  it('each has a rule in the stylesheet, or is applied as data-theme or page zoom', () => {
    const css = fs.readFileSync('src/renderer/src/styles/app.css', 'utf8')
    const byScript = /^sk-a11y-(contrast|light|size-\d+)$/
    const styled = Object.keys(accessibilityClasses(DEFAULT_ACCESSIBILITY, false)).filter(
      (name) => !byScript.test(name)
    )
    expect(styled.length).toBeGreaterThanOrEqual(8)
    for (const name of styled) expect(css).toContain(`.${name}`)
  })
})

const theme = (type: ThemeData['type'], bg: string, fg: string): ThemeData => ({
  id: 't',
  label: 'T',
  type,
  colors: { 'editor.background': bg, 'editor.foreground': fg, descriptionForeground: fg },
  tokenColors: []
})

describe('highContrastVars', () => {
  it.each(BUILTIN_THEMES.map((t) => [t.id, t] as const))('%s: raises text and borders', (_id, t) => {
    const before = themeToVars(t)
    const vars = highContrastVars(before)
    expect(worst(vars, '--fg')).toBeGreaterThanOrEqual(Math.min(12, worst(before, '--fg')))
    expect(worst(vars, '--muted')).toBeGreaterThanOrEqual(7)
    expect(worst(vars, '--border')).toBeGreaterThanOrEqual(3)
    expect(worst(vars, '--border')).toBeGreaterThanOrEqual(worst(before, '--border'))
    for (const token of ['--danger', '--warn', '--ok', '--info']) expect(worst(vars, token)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(vars['--accent'], vars['--accent-soft'])).toBeGreaterThanOrEqual(4.5)
    expect(contrast(vars['--accent-fg'], vars['--accent'])).toBeGreaterThanOrEqual(4.5)
    expect(contrast(vars['--selection-fg'], vars['--selection'])).toBeGreaterThanOrEqual(7)
  })

  it('leaves surfaces and the colour scheme alone', () => {
    const before = themeToVars(BUILTIN_THEMES[0])
    const vars = highContrastVars(before)
    for (const token of [...SURFACES, '--scheme']) expect(vars[token]).toBe(before[token])
  })

  it('handles an imported low-contrast theme, light or dark', () => {
    for (const t of [theme('light', '#F5F0E0', '#9A9484'), theme('dark', '#202028', '#6E6E78')]) {
      const vars = highContrastVars(themeToVars(t))
      expect(worst(vars, '--fg')).toBeGreaterThanOrEqual(12)
      expect(worst(vars, '--muted')).toBeGreaterThanOrEqual(7)
    }
  })
})

describe('accessibility settings persistence', () => {
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-a11y-'))
    vi.stubEnv('SKRIBLY_DATA_DIR', dir)
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const write = (value: unknown) => fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(value))

  it('gives a settings file from an older version the defaults', async () => {
    write({ fontSize: 14 })
    const { getSettings } = await import('../src/main/services/settings')
    expect(getSettings().accessibility).toEqual(DEFAULT_ACCESSIBILITY)
    expect(getSettings().fontSize).toBe(14)
  })

  it('repairs a corrupt stored value on read', async () => {
    write({ accessibility: { size: 999, on: ['links', 'nope'] } })
    const { getSettings } = await import('../src/main/services/settings')
    expect(getSettings().accessibility).toEqual({ size: 100, on: ['links'] })
  })

  it('writes a choice to disk', async () => {
    const { setSettings } = await import('../src/main/services/settings')
    setSettings({ accessibility: { size: 130, on: ['grayscale', 'focus'] } })
    const stored = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))
    expect(stored.accessibility).toEqual({ size: 130, on: ['grayscale', 'focus'] })
  })
})

describe('accessibility copy', () => {
  const source = fs.readFileSync('src/renderer/src/components/AccessibilitySettings.tsx', 'utf8')
  const strings = [
    ...source.matchAll(
      /\b(?:title|text|aria-label)="([^"]+)"|<(?:h1|p)>([^<]+)<|'(Przywrócono[^']+)'|<\/?RotateCcw \/> ([^<]+)<|<h2[^>]*>([^<]+)</g
    )
  ].map((m) => (m[1] || m[2] || m[3] || m[4] || m[5]).replace(/\s+/g, ' ').trim())

  it('has an English entry for every visible string', () => {
    expect(strings.length).toBeGreaterThanOrEqual(15)
    const dict = en as Record<string, string>
    for (const s of strings) expect(dict[s]).toBeTruthy()
  })

  it('offers the agreed text sizes', () => {
    expect(TEXT_SIZES).toEqual([100, 110, 120, 130, 140])
  })

  it('claims no standards compliance', () => {
    for (const text of [...strings, ...strings.map((s) => (en as Record<string, string>)[s])])
      expect(text).not.toMatch(/WCAG|complian|zgodn\w+ z (?:WCAG|norm)/i)
  })
})
