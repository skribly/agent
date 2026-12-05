/*
 * This module holds the reader settings of the Agent: the switches of the accessibility panel of the Skribly sites,
 * with the same names, values and order, taken from @skribly/ui (site/a11y): text sizes 100 to 140, the colour modes
 * grayscale, contrast, invert and light (one at a time), and the reading options links, font, motion and focus. The
 * stored value has the panel's shape, { size, on }, and settingsClasses gives the same classes on <html> the sites
 * set (sk-a11y-*, plus a11y-reduce-motion and a11y-strong-focus); the system's reduced motion adds a11y-reduce-motion
 * too. These helpers stay free of the DOM so the main process, the demo mock and the renderer agree on what a valid
 * stored value is. A value from an older build or a hand edit falls back to the defaults one field at a time.
 *
 * Older builds stored { textScale, highContrast, reduceMotion, underlineLinks, strongFocus }. migrateAccessibility
 * maps each to one switch (text scale to size, high contrast to the contrast mode, reduced motion to motion,
 * underlined links to links, strong focus to focus) and keeps the old object under legacy.accessibility.
 * migrateSettings runs it after the theme migration, on the accessibility value as it was read, so high contrast also
 * becomes the contrast theme. The contrast and light colour modes show the kit's contrast or light theme over any chosen
 * theme (forcedTheme), so they need no colour of their own; grayscale and invert are filters. An explicit "keep animations" against the system has no switch on the panel: it is kept
 * only in the copy, and the system preference applies again.
 */

import {
  COLOUR_MODES,
  defaultSettings,
  parseSettings,
  READING_OPTIONS,
  settingsClasses,
  stepSize,
  TEXT_SIZES,
  toggleOption
} from '@skribly/ui/site/a11y.js'
import { migrateThemeSetting } from './themes'
import type { AccessibilitySettings, Settings } from './types'

export { COLOUR_MODES, READING_OPTIONS, stepSize, TEXT_SIZES, toggleOption }

export const A11Y_OPTIONS = [...COLOUR_MODES, ...READING_OPTIONS] as const

export const DEFAULT_ACCESSIBILITY: AccessibilitySettings = defaultSettings()

export function normalizeAccessibility(raw: unknown): AccessibilitySettings {
  if (!raw || typeof raw !== 'object') return defaultSettings()
  return parseSettings(JSON.stringify(raw)) ?? defaultSettings()
}

export const isColourMode = (option: string): boolean => (COLOUR_MODES as readonly string[]).includes(option)

export function accessibilityClasses(a: AccessibilitySettings, systemReducedMotion: boolean): Record<string, boolean> {
  const on = new Set(settingsClasses(a))
  const known = [
    ...A11Y_OPTIONS.map((option) => `sk-a11y-${option}`),
    ...TEXT_SIZES.filter((size) => size !== 100).map((size) => `sk-a11y-size-${size}`),
    'a11y-reduce-motion',
    'a11y-strong-focus'
  ]
  const classes = Object.fromEntries(known.map((name) => [name, on.has(name)]))
  if (systemReducedMotion) classes['a11y-reduce-motion'] = true
  return classes
}

export function forcedTheme(a: AccessibilitySettings): 'contrast' | 'light' | undefined {
  if (a.on.includes('contrast')) return 'contrast'
  if (a.on.includes('light')) return 'light'
  return undefined
}

export const LEGACY_ACCESSIBILITY_KEYS = [
  'textScale',
  'highContrast',
  'reduceMotion',
  'underlineLinks',
  'strongFocus'
] as const

const OLD_TO_NEW = [
  ['highContrast', 'contrast'],
  ['underlineLinks', 'links'],
  ['reduceMotion', 'motion'],
  ['strongFocus', 'focus']
] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export function migrateAccessibility(
  settings: Settings,
  previous: unknown = settings.accessibility
): Settings | undefined {
  if (!isRecord(previous) || !LEGACY_ACCESSIBILITY_KEYS.some((key) => key in previous)) return undefined
  const size = (TEXT_SIZES as readonly unknown[]).includes(previous.textScale)
    ? (previous.textScale as AccessibilitySettings['size'])
    : DEFAULT_ACCESSIBILITY.size
  const on = OLD_TO_NEW.filter(([old]) => previous[old] === true).map(([, option]) => option)
  return {
    ...settings,
    accessibility: { size, on },
    legacy: { ...(isRecord(settings.legacy) ? settings.legacy : {}), accessibility: previous }
  }
}

export function migrateSettings(saved: Settings): Settings | undefined {
  const themed = migrateThemeSetting(saved)
  return migrateAccessibility(themed ?? saved, saved.accessibility) ?? themed
}
