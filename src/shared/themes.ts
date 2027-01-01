/*
 * This module defines built-in themes and converts theme colors into renderer and terminal variables.
 * Theme views, accessibility features, and tests use these color utilities.
 *
 * The interface colours come from the tokens of @skribly/ui: app.css aliases its variables to the --sk-* tokens, and
 * data-theme on the root picks the kit's light, dark or contrast set. The setting is one of the kit's four sk-theme
 * values (light, dark, contrast, system); older builds stored themeMode plus accessibility.highContrast, which
 * migrateThemeSetting turns into the new value once, keeping the old values under legacy.theme. It runs on the settings
 * as read: a themeMode or highContrast key can only come from a file an older build wrote, and the result has neither,
 * so the next read finds nothing to do. A chosen imported theme turns the optional layer on, so nobody loses one,
 * and high contrast wins over the day or night mode it was paired with. The built-in themes
 * below exist for the terminal and Monaco, which need plain colours: their surfaces and text are the kit's token values,
 * and only the ANSI and syntax colours, which the kit has no tokens for, are written here.
 *
 * The app themes speak the language of VS Code themes (the same color keys), so the built in themes and the ones imported
 * from VS Code, Cursor or Open VSX go through the same mapping to CSS variables. Imported themes are an optional layer
 * above the tokens, off by default (customThemes). Hex colors (#rgb, #rrggbb, #rrggbbaa)
 * become [r, g, b, a]; two colors are mixed by t, and a color with transparency is first flattened on the background.
 * The CSS variables of the interface come from the theme colors: missing keys are derived from the background and the
 * text, and the accent is kept at WCAG 3:1 against the background (many themes have a pale focusBorder), with text on the
 * accent at 4.5:1 at least. button.foreground fits only button.background, so with another or corrected accent a readable
 * color is taken. The high contrast variant, used when the contrast theme is chosen with an imported theme on, works on
 * the tokens rather than on fixed colours, so it holds for any installed theme, light or dark: each foreground moves
 * towards black or white, whichever contrasts more with the surface, only as far as it needs to, so the theme stays
 * recognisable. A theme whose surfaces differ widely (dark activity bar on a light editor) cannot satisfy every surface
 * with one colour, so the fallback there is the strongest colour available.
 */

import { tokens } from '@skribly/ui/tokens'
import type { Settings, ThemeChoice, ThemeData } from './types'

export const THEME_CHOICES: readonly ThemeChoice[] = ['light', 'dark', 'contrast', 'system']

export type ResolvedTheme = Exclude<ThemeChoice, 'system'>

export const isThemeChoice = (value: unknown): value is ThemeChoice =>
  (THEME_CHOICES as readonly unknown[]).includes(value)

export function resolveTheme(choice: ThemeChoice, systemDark: boolean, systemContrast = false): ResolvedTheme {
  if (choice !== 'system') return choice
  if (systemContrast) return 'contrast'
  return systemDark ? 'dark' : 'light'
}

export const BUILTIN_THEME_IDS: Record<ResolvedTheme, string> = {
  light: 'builtin:skribly-light',
  dark: 'builtin:skribly-dark',
  contrast: 'builtin:skribly-contrast'
}

export const isBuiltinThemeId = (id: unknown): boolean => typeof id === 'string' && id.startsWith('builtin:')

const surfaceColours = (t: (typeof tokens)[ResolvedTheme]): Record<string, string> => ({
  'editor.background': t.bg,
  'editor.foreground': t.fg,
  'sideBar.background': t.side,
  'activityBar.background': t.bar,
  'panel.background': t.sunken,
  'titleBar.activeBackground': t.bar,
  focusBorder: t.focus,
  'button.background': t.accent,
  'button.foreground': t['accent-fg'],
  'list.activeSelectionBackground': t.selected,
  'list.hoverBackground': t.hover,
  'input.background': t.input,
  'input.border': t['border-strong'],
  'editorWidget.background': t.surface,
  'widget.border': t.border,
  descriptionForeground: t.muted,
  errorForeground: t.danger,
  'editorWarning.foreground': t.warn,
  'editorInfo.foreground': t.info,
  'testing.iconPassed': t.ok,
  'textLink.foreground': t['accent-text'],
  'terminal.background': t.bg,
  'terminal.foreground': t.fg,
  'terminalCursor.foreground': t.accent
})

export const BUILTIN_THEMES: ThemeData[] = [
  {
    id: BUILTIN_THEME_IDS.light,
    label: 'Skribly · Pergamin',
    type: 'light',
    colors: {
      ...surfaceColours(tokens.light),
      'terminal.ansiBlack': '#14171D',
      'terminal.ansiRed': '#B42318',
      'terminal.ansiGreen': '#067647',
      'terminal.ansiYellow': '#B54708',
      'terminal.ansiBlue': '#1D4ED8',
      'terminal.ansiMagenta': '#7E22CE',
      'terminal.ansiCyan': '#0E7490',
      'terminal.ansiWhite': '#D0D5DD',
      'terminal.ansiBrightBlack': '#667085',
      'terminal.ansiBrightRed': '#D92D20',
      'terminal.ansiBrightGreen': '#079455',
      'terminal.ansiBrightYellow': '#DC6803',
      'terminal.ansiBrightBlue': '#2563EB',
      'terminal.ansiBrightMagenta': '#9333EA',
      'terminal.ansiBrightCyan': '#0891B2',
      'terminal.ansiBrightWhite': '#FFFFFF'
    },
    tokenColors: [
      { scope: ['comment'], settings: { foreground: '#8A8F98', fontStyle: 'italic' } },
      { scope: ['keyword', 'storage'], settings: { foreground: '#9A3F06' } },
      { scope: ['string'], settings: { foreground: '#067647' } },
      { scope: ['constant.numeric', 'constant.language'], settings: { foreground: '#1D4ED8' } },
      { scope: ['entity.name.function', 'support.function'], settings: { foreground: '#7E22CE' } },
      { scope: ['entity.name.type', 'support.type', 'entity.name.class'], settings: { foreground: '#0E7490' } },
      { scope: ['variable'], settings: { foreground: '#14171D' } }
    ]
  },
  {
    id: BUILTIN_THEME_IDS.dark,
    label: 'Skribly · Atrament',
    type: 'dark',
    colors: {
      ...surfaceColours(tokens.dark),
      'terminal.ansiBlack': '#1F232B',
      'terminal.ansiRed': '#F97066',
      'terminal.ansiGreen': '#47CD89',
      'terminal.ansiYellow': '#F5B653',
      'terminal.ansiBlue': '#7CA9FF',
      'terminal.ansiMagenta': '#C29BFF',
      'terminal.ansiCyan': '#5FD4E6',
      'terminal.ansiWhite': '#D0D5DD',
      'terminal.ansiBrightBlack': '#667085',
      'terminal.ansiBrightRed': '#FDA29B',
      'terminal.ansiBrightGreen': '#75E0A7',
      'terminal.ansiBrightYellow': '#FEC84B',
      'terminal.ansiBrightBlue': '#A4C4FF',
      'terminal.ansiBrightMagenta': '#D9C2FF',
      'terminal.ansiBrightCyan': '#9BE7F2',
      'terminal.ansiBrightWhite': '#FFFFFF'
    },
    tokenColors: [
      { scope: ['comment'], settings: { foreground: '#6B7280', fontStyle: 'italic' } },
      { scope: ['keyword', 'storage'], settings: { foreground: '#F5B653' } },
      { scope: ['string'], settings: { foreground: '#75E0A7' } },
      { scope: ['constant.numeric', 'constant.language'], settings: { foreground: '#7CA9FF' } },
      { scope: ['entity.name.function', 'support.function'], settings: { foreground: '#C29BFF' } },
      { scope: ['entity.name.type', 'support.type', 'entity.name.class'], settings: { foreground: '#5FD4E6' } },
      { scope: ['variable'], settings: { foreground: '#ECEDF0' } }
    ]
  },
  {
    id: BUILTIN_THEME_IDS.contrast,
    label: 'Skribly · Wysoki kontrast',
    type: 'hc',
    colors: surfaceColours(tokens.contrast),
    tokenColors: []
  }
]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export function migrateThemeSetting(settings: Settings): Settings | undefined {
  const saved = settings as Settings & { themeMode?: unknown }
  const a11y: Record<string, unknown> = isRecord(saved.accessibility) ? saved.accessibility : {}
  if (!('themeMode' in saved) && !('highContrast' in a11y)) return undefined
  const { themeMode, ...rest } = saved
  const { highContrast, ...accessibility } = a11y
  const kept = isThemeChoice(saved.theme) ? saved.theme : 'system'
  const theme: ThemeChoice =
    highContrast === true
      ? 'contrast'
      : themeMode === 'light' || themeMode === 'dark' || themeMode === 'system'
        ? themeMode
        : kept
  const customThemes =
    saved.customThemes === true || !isBuiltinThemeId(saved.lightTheme) || !isBuiltinThemeId(saved.darkTheme)
  return {
    ...rest,
    theme,
    customThemes,
    accessibility: accessibility as unknown as Settings['accessibility'],
    legacy: { ...(isRecord(saved.legacy) ? saved.legacy : {}), theme: { themeMode, highContrast } }
  }
}

export function parseColor(hex: string | undefined): [number, number, number, number] | undefined {
  if (!hex || !hex.startsWith('#')) return undefined
  let h = hex.slice(1)
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('')
  if ((h.length !== 6 && h.length !== 8) || /[^0-9a-f]/i.test(h)) return undefined
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16)
  return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1]
}

const toHex = ([r, g, b]: number[]) =>
  '#' +
  [r, g, b]
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')

export function mix(a: string, b: string, t: number): string {
  const ca = parseColor(a)
  const cb = parseColor(b)
  if (!ca || !cb) return a
  return toHex([0, 1, 2].map((i) => ca[i] + (cb[i] - ca[i]) * t))
}

const lin = (v: number) => {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

export function luminance(color: string): number {
  const c = parseColor(color)
  if (!c) return 0
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
}

export function contrast(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].toSorted((x, y) => y - x)
  return (l1 + 0.05) / (l2 + 0.05)
}

const flat = (color: string | undefined, bg: string): string | undefined => {
  const c = parseColor(color)
  if (!c) return undefined
  if (c[3] >= 1) return toHex(c)
  return mix(bg, toHex(c), c[3])
}

export function themeToVars(theme: ThemeData): Record<string, string> {
  const c = theme.colors
  const dark = theme.type !== 'light'
  const bg = flat(c['editor.background'], dark ? '#000000' : '#FFFFFF') || (dark ? '#1E1E1E' : '#FFFFFF')
  const fg = flat(c['editor.foreground'] || c['foreground'], bg) || (dark ? '#D4D4D4' : '#1F1F1F')
  const side = flat(c['sideBar.background'], bg) || mix(bg, dark ? '#000000' : '#000000', dark ? 0.15 : 0.03)
  const activity = flat(c['activityBar.background'], bg) || mix(side, dark ? '#000000' : '#000000', 0.06)
  const panel = flat(c['panel.background'], bg) || side
  const base =
    [
      c['button.background'],
      c['focusBorder'],
      c['textLink.foreground'],
      c['activityBarBadge.background'],
      c['progressBar.background']
    ]
      .map((v) => flat(v, bg))
      .find((v) => v && contrast(v, bg) >= 2.2) || (dark ? '#F5B653' : '#B45309')
  let accent = base
  for (const t of [0.35, 0.5, 0.65, 0.8, 1]) {
    if (contrast(accent, bg) >= 3) break
    accent = mix(base, fg, t)
  }
  const ownFg = flat(c['button.foreground'], accent)
  const preferredFg = contrast(accent, '#111111') >= contrast(accent, '#FFFFFF') ? '#111111' : '#FFFFFF'
  const accentFg =
    ownFg && contrast(ownFg, accent) >= 4.5 ? ownFg : contrast(preferredFg, accent) >= 4.5 ? preferredFg : '#000000'
  const muted = flat(c['descriptionForeground'], bg) || mix(fg, bg, 0.38)
  const border =
    flat(c['widget.border'] || c['panel.border'] || c['sideBar.border'] || c['input.border'], bg) ||
    mix(bg, fg, dark ? 0.14 : 0.12)
  const elev = flat(c['editorWidget.background'] || c['dropdown.background'], bg) || mix(bg, fg, dark ? 0.05 : 0.02)
  const hover = flat(c['list.hoverBackground'], side) || mix(side, fg, 0.06)
  const selection = flat(c['list.activeSelectionBackground'], side) || mix(side, accent, 0.22)
  const input = flat(c['input.background'], bg) || elev
  return {
    '--bg': bg,
    '--fg': fg,
    '--side': side,
    '--activity': activity,
    '--panel': panel,
    '--elev': elev,
    '--muted': muted,
    '--border': border,
    '--hover': hover,
    '--selection': selection,
    '--selection-fg': flat(c['list.activeSelectionForeground'], selection) || fg,
    '--input': input,
    '--accent': accent,
    '--accent-fg': accentFg,
    '--accent-soft': mix(bg, accent, dark ? 0.18 : 0.12),
    '--danger': flat(c['errorForeground'], bg) || (dark ? '#F97066' : '#B42318'),
    '--warn': flat(c['editorWarning.foreground'], bg) || (dark ? '#FDB022' : '#B54708'),
    '--ok':
      flat(c['testing.iconPassed'] || c['gitDecoration.addedResourceForeground'], bg) || (dark ? '#47CD89' : '#067647'),
    '--info': flat(c['editorInfo.foreground'], bg) || (dark ? '#7CA9FF' : '#1D4ED8'),
    '--shadow': dark ? '0 10px 30px rgba(0,0,0,.45)' : '0 10px 30px rgba(20,23,29,.10)',
    '--scheme': dark ? 'dark' : 'light'
  }
}

const SURFACES = ['--bg', '--side', '--activity', '--panel', '--elev', '--input', '--hover']

export function highContrastVars(vars: Record<string, string>): Record<string, string> {
  const surfaces = SURFACES.map((key) => vars[key])
  const raise = (color: string, target: number, over: string[] = surfaces): string => {
    const extreme = contrast(over[0], '#000000') >= contrast(over[0], '#FFFFFF') ? '#000000' : '#FFFFFF'
    for (const t of [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) {
      const candidate = mix(color, extreme, t)
      if (over.every((surface) => contrast(candidate, surface) >= target)) return candidate
    }
    return extreme
  }
  const dark = vars['--scheme'] === 'dark'
  const accent = raise(vars['--accent'], 6)
  return {
    ...vars,
    '--fg': raise(vars['--fg'], 12),
    '--muted': raise(vars['--muted'], 7),
    '--border': raise(vars['--border'], 3),
    '--selection-fg': raise(vars['--selection-fg'], 7, [vars['--selection']]),
    '--accent': accent,
    '--accent-fg': contrast(accent, '#000000') >= contrast(accent, '#FFFFFF') ? '#000000' : '#FFFFFF',
    '--accent-soft': mix(vars['--bg'], accent, dark ? 0.18 : 0.12),
    '--danger': raise(vars['--danger'], 4.5),
    '--warn': raise(vars['--warn'], 4.5),
    '--ok': raise(vars['--ok'], 4.5),
    '--info': raise(vars['--info'], 4.5)
  }
}

export function terminalTheme(theme: ThemeData): Record<string, string> {
  const c = theme.colors
  const vars = themeToVars(theme)
  const pick = (key: string, fallback: string) => flat(c[key], vars['--bg']) || fallback
  const names = ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White']
  const out: Record<string, string> = {
    background: pick('terminal.background', vars['--bg']),
    foreground: pick('terminal.foreground', vars['--fg']),
    cursor: pick('terminalCursor.foreground', vars['--accent']),
    selectionBackground: vars['--accent'],
    selectionForeground: vars['--accent-fg'],
    selectionInactiveBackground: mix(vars['--bg'], vars['--accent'], 0.6)
  }
  const defaults =
    theme.type === 'light'
      ? [
          '#000000',
          '#CD3131',
          '#00BC00',
          '#949800',
          '#0451A5',
          '#BC05BC',
          '#0598BC',
          '#555555',
          '#666666',
          '#CD3131',
          '#14CE14',
          '#B5BA00',
          '#0451A5',
          '#BC05BC',
          '#0598BC',
          '#A5A5A5'
        ]
      : [
          '#000000',
          '#CD3131',
          '#0DBC79',
          '#E5E510',
          '#2472C8',
          '#BC3FBC',
          '#11A8CD',
          '#E5E5E5',
          '#666666',
          '#F14C4C',
          '#23D18B',
          '#F5F543',
          '#3B8EEA',
          '#D670D6',
          '#29B8DB',
          '#E5E5E5'
        ]
  names.forEach((n, i) => {
    out[n.toLowerCase()] = pick(`terminal.ansi${n}`, defaults[i])
    out[`bright${n}`] = pick(`terminal.ansiBright${n}`, defaults[i + 8])
  })
  return out
}
