/*
 * Tests color processing, accessible theme variables, and terminal theme generation.
 * The tests cover built in themes and fallback behavior for custom theme data.
 */

import { describe, expect, it } from 'vitest'
import type { ThemeData } from '@shared/types'
import { BUILTIN_THEMES, contrast, luminance, mix, parseColor, terminalTheme, themeToVars } from '@shared/themes'

const theme = (type: ThemeData['type'], colors: Record<string, string>): ThemeData => ({
  id: 'test',
  label: 'Test',
  type,
  colors,
  tokenColors: []
})
const HEX = /^#[0-9a-f]{6}$/i
const COLOR_VARS = [
  '--bg',
  '--fg',
  '--side',
  '--activity',
  '--panel',
  '--elev',
  '--muted',
  '--border',
  '--hover',
  '--selection',
  '--selection-fg',
  '--input',
  '--accent',
  '--accent-fg',
  '--accent-soft',
  '--danger',
  '--warn',
  '--ok',
  '--info'
]

describe('kolory', () => {
  it('parseColor czyta #rgb, #rgba, #rrggbb i #rrggbbaa', () => {
    expect(parseColor('#abc')).toEqual([0xaa, 0xbb, 0xcc, 1])
    expect(parseColor('#112233')).toEqual([0x11, 0x22, 0x33, 1])
    expect(parseColor('#11223380')?.[3]).toBeCloseTo(0x80 / 255)
    expect(parseColor('#abcd')?.[3]).toBeCloseTo(0xdd / 255)
  })

  it('parseColor odrzuca to, co nie jest kolorem heksadecymalnym', () => {
    for (const value of [undefined, '', 'red', 'rgb(0,0,0)', '#12345', '#zzzzzz', '#12g456'])
      expect(parseColor(value)).toBeUndefined()
  })

  it('mix interpoluje kanały, a przy błędnym kolorze zwraca pierwszy', () => {
    expect(mix('#000000', '#FFFFFF', 0)).toBe('#000000')
    expect(mix('#000000', '#FFFFFF', 1)).toBe('#ffffff')
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080')
    expect(mix('#FF0000', '#0000FF', 0.25)).toBe('#bf0040')
    expect(mix('nope', '#FFFFFF', 0.5)).toBe('nope')
  })

  it('luminancja i kontrast wg WCAG', () => {
    expect(luminance('#FFFFFF')).toBeCloseTo(1)
    expect(luminance('#000000')).toBe(0)
    expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21)
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21)
    expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2)
    expect(contrast('#123456', '#123456')).toBe(1)
  })
})

const hex = (n: number) => n.toString(16).padStart(2, '0')

describe('themeToVars', () => {
  it.each(BUILTIN_THEMES.map((t) => [t.id, t] as const))('%s: komplet czytelnych zmiennych', (_id, t) => {
    const vars = themeToVars(t)
    for (const key of COLOR_VARS) expect(vars[key]).toMatch(HEX)
    expect(vars['--scheme']).toBe(t.type === 'light' ? 'light' : 'dark')
    expect(contrast(vars['--fg'], vars['--bg'])).toBeGreaterThanOrEqual(7)
    expect(contrast(vars['--accent'], vars['--bg'])).toBeGreaterThanOrEqual(3)
    expect(contrast(vars['--accent-fg'], vars['--accent'])).toBeGreaterThanOrEqual(4.5)
  })

  it('bierze kolory motywu (Pergamin)', () => {
    const vars = themeToVars(BUILTIN_THEMES[0])
    expect(vars['--bg']).toBe('#fffdf8')
    expect(vars['--accent']).toBe('#b45309')
    expect(vars['--accent-fg']).toBe('#ffffff')
    expect(vars['--danger']).toBe('#b42318')
  })

  it('wylicza brakujące kolory z tła i tekstu', () => {
    const vars = themeToVars(theme('dark', { 'editor.background': '#1E1E1E', 'editor.foreground': '#D4D4D4' }))
    for (const key of COLOR_VARS) expect(vars[key]).toMatch(HEX)
    expect(vars['--side']).not.toBe(vars['--bg'])
    expect(vars['--accent']).toBe('#F5B653')
    expect(vars['--danger']).toBe('#F97066')
    expect(vars['--scheme']).toBe('dark')
  })

  it('pusty motyw jasny dostaje bezpieczne domyślne kolory', () => {
    const vars = themeToVars(theme('light', {}))
    expect(vars['--bg']).toBe('#FFFFFF')
    expect(vars['--fg']).toBe('#1F1F1F')
    expect(vars['--accent']).toBe('#B45309')
  })

  it('spłaszcza kolory z przezroczystością na tle', () => {
    const vars = themeToVars(
      theme('dark', { 'editor.background': '#000000', 'editor.foreground': '#FFFFFF', 'widget.border': '#FFFFFF80' })
    )
    expect(vars['--border']).toBe('#808080')
  })

  it('blady akcent zastępuje domyślnym', () => {
    const vars = themeToVars(
      theme('light', { 'editor.background': '#FFFFFF', 'editor.foreground': '#333333', focusBorder: '#FFE4B5' })
    )
    expect(vars['--accent']).toBe('#B45309')
  })

  it('akcent poniżej 3:1 jest przyciemniany/rozjaśniany aż do 3:1', () => {
    const vars = themeToVars(
      theme('dark', { 'editor.background': '#002B36', 'editor.foreground': '#839496', focusBorder: '#BB0000' })
    )
    expect(contrast(vars['--accent'], vars['--bg'])).toBeGreaterThanOrEqual(3)
  })

  it('tekst na jasnym akcencie jest ciemny', () => {
    const vars = themeToVars(
      theme('dark', { 'editor.background': '#1E1E1E', 'editor.foreground': '#CCCCCC', 'button.background': '#00CC88' })
    )
    expect(vars['--accent']).toBe('#00cc88')
    expect(vars['--accent-fg']).toBe('#111111')
  })

  it('button.foreground motywu zostaje, gdy jest czytelny, a nieczytelny jest zastępowany', () => {
    const readable = themeToVars(
      theme('light', {
        'editor.background': '#FFFFFF',
        'editor.foreground': '#333333',
        'button.background': '#0E639C',
        'button.foreground': '#FFFFFF'
      })
    )
    expect(readable['--accent']).toBe('#0e639c')
    expect(readable['--accent-fg']).toBe('#ffffff')
    const unreadable = themeToVars(
      theme('dark', {
        'editor.background': '#1E1E1E',
        'editor.foreground': '#CCCCCC',
        'button.background': '#FFD60A',
        'button.foreground': '#FFFFFF'
      })
    )
    expect(unreadable['--accent-fg']).toBe('#111111')
  })

  it('dla dowolnego akcentu: akcent ≥ 3:1 wobec tła, tekst na nim ≥ 4.5:1', () => {
    const bases: Array<[ThemeData['type'], string, string]> = [
      ['light', '#FFFFFF', '#333333'],
      ['light', '#FAFAFA', '#555555'],
      ['dark', '#1E1E1E', '#CCCCCC'],
      ['dark', '#282A36', '#F8F8F2'],
      ['dark', '#002B36', '#839496'],
      ['hc', '#000000', '#FFFFFF']
    ]
    for (const [type, bg, fg] of bases) {
      for (let r = 0; r < 256; r += 51) {
        for (let g = 0; g < 256; g += 51) {
          for (let b = 0; b < 256; b += 51) {
            const accent = `#${hex(r)}${hex(g)}${hex(b)}`
            const vars = themeToVars(
              theme(type, { 'editor.background': bg, 'editor.foreground': fg, focusBorder: accent })
            )
            expect(contrast(vars['--accent'], vars['--bg']), `${type} ${bg} ${accent}`).toBeGreaterThanOrEqual(3)
            expect(contrast(vars['--accent-fg'], vars['--accent']), `${type} ${bg} ${accent}`).toBeGreaterThanOrEqual(
              4.5
            )
          }
        }
      }
    }
  })
})

describe('terminalTheme', () => {
  const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']

  it('ma tło, tekst, kursor, zaznaczenie i 16 kolorów ANSI', () => {
    const t = terminalTheme(BUILTIN_THEMES[1])
    const expected = [
      'background',
      'foreground',
      'cursor',
      'selectionBackground',
      'selectionForeground',
      'selectionInactiveBackground',
      ...ANSI,
      ...ANSI.map((n) => `bright${n[0].toUpperCase()}${n.slice(1)}`)
    ]
    expect(Object.keys(t).toSorted()).toEqual(expected.toSorted())
    for (const value of Object.values(t)) expect(value).toMatch(HEX)
  })

  it('bierze kolory terminala z motywu', () => {
    const t = terminalTheme(BUILTIN_THEMES[1])
    expect(t.background).toBe('#111318')
    expect(t.red).toBe('#f97066')
    expect(t.brightWhite).toBe('#ffffff')
    expect(t.cursor).toBe('#f5b653')
  })

  it('bez kolorów ANSI używa domyślnych VS Code dla jasnych i ciemnych motywów', () => {
    const dark = terminalTheme(BUILTIN_THEMES[2])
    expect(dark.red).toBe('#CD3131')
    expect(dark.brightBlue).toBe('#3B8EEA')
    const light = terminalTheme(theme('light', { 'editor.background': '#FFFFFF', 'editor.foreground': '#000000' }))
    expect(light.white).toBe('#555555')
    expect(light.green).toBe('#00BC00')
  })

  it('tło i kursor z interfejsu, gdy motyw ich nie podaje', () => {
    const t = terminalTheme(
      theme('dark', { 'editor.background': '#1E1E1E', 'editor.foreground': '#D4D4D4', 'button.background': '#0E639C' })
    )
    const vars = themeToVars(
      theme('dark', { 'editor.background': '#1E1E1E', 'editor.foreground': '#D4D4D4', 'button.background': '#0E639C' })
    )
    expect(t.background).toBe(vars['--bg'])
    expect(t.foreground).toBe(vars['--fg'])
    expect(t.cursor).toBe(vars['--accent'])
    expect(t.selectionBackground).toBe(vars['--accent'])
  })
})
