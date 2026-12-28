/*
 * Applies theme variables and converts theme token colors for terminal and Monaco editors.
 * It is used by the renderer whenever the selected application theme changes.
 *
 * The interface takes its colours from the @skribly/ui tokens: data-theme on the root picks the kit's light, dark or
 * contrast set and data-density its sizes ("compact" by default, the kit's larger set when the person picks
 * "comfortable"). data-accent swaps the accent for one of the kit's tones (never in the contrast theme), data-font picks
 * the kit's Inter or the system font, and --rail-panel-width is the sidebar panel width from Settings. An imported
 * VS Code or Open VSX theme is an optional layer set as inline variables over the token aliases of app.css (raised by
 * highContrastVars when the contrast theme is chosen); the variables of the previous layer are removed first, so
 * turning the layer off leaves only the tokens.
 * The Monaco theme is built from the colors and token rules of a VS Code theme.
 */

import type { ThemeData } from '@shared/types'
import { BUILTIN_THEME_IDS, BUILTIN_THEMES, highContrastVars, themeToVars, terminalTheme } from '@shared/themes'
import type { ResolvedTheme } from '@shared/themes'
import {
  accentShown,
  SIDEBAR_REM,
  type Accent,
  type Density,
  type ChatWidth,
  type SidebarWidth,
  type UiFont
} from '@shared/preferences'

let layered: string[] = []

const kitTheme = (resolved: ResolvedTheme, imported?: ThemeData): ResolvedTheme => {
  if (!imported || resolved === 'contrast') return resolved
  if (imported.type === 'hc') return 'contrast'
  return imported.type === 'light' ? 'light' : 'dark'
}

export const builtinTheme = (resolved: ResolvedTheme): ThemeData =>
  BUILTIN_THEMES.find((t) => t.id === BUILTIN_THEME_IDS[resolved]) || BUILTIN_THEMES[0]

export interface Look {
  accent: Accent
  density: Density
  uiFont: UiFont
  sidebarWidth: SidebarWidth
  chatWidth?: ChatWidth
}

export function applyTheme(resolved: ResolvedTheme, fontSize: number, imported?: ThemeData, look?: Look): void {
  const root = document.documentElement
  for (const key of layered) root.style.removeProperty(key)
  layered = []
  if (imported) {
    const base = themeToVars(imported)
    const vars = resolved === 'contrast' ? highContrastVars(base) : base
    for (const [key, value] of Object.entries(vars)) {
      if (key === '--scheme') continue
      root.style.setProperty(key, value)
      layered.push(key)
    }
  }
  root.style.removeProperty('color-scheme')
  root.style.setProperty('--fs', `${fontSize}px`)
  root.dataset.theme = kitTheme(resolved, imported)
  root.dataset.density = look?.density ?? 'compact'
  root.dataset.accent = accentShown(look?.accent ?? 'theme', root.dataset.theme)
  root.dataset.font = look?.uiFont ?? 'kit'
  root.dataset.chatWidth = look?.chatWidth ?? 'standard'
  root.style.setProperty('--rail-panel-width', `${SIDEBAR_REM[look?.sidebarWidth ?? 'normal']}rem`)
}

export const xtermTheme = (theme: ThemeData) => terminalTheme(theme)

export function monacoTheme(theme: ThemeData) {
  const rules: Array<{ token: string; foreground?: string; fontStyle?: string }> = []
  for (const tc of theme.tokenColors || []) {
    const scopes = Array.isArray(tc.scope) ? tc.scope : (tc.scope || '').split(',').map((s) => s.trim())
    for (const scope of scopes) {
      if (!scope) continue
      rules.push({
        token: scope,
        foreground: tc.settings.foreground?.replace('#', ''),
        fontStyle: tc.settings.fontStyle
      })
    }
  }
  const colors: Record<string, string> = {}
  for (const [k, v] of Object.entries(theme.colors))
    if (
      /^#[0-9a-f]{3,8}$/i.test(v) &&
      /^(editor|editorLineNumber|editorCursor|editorGutter|diffEditor|editorIndentGuide|editorWhitespace|scrollbarSlider|minimap)/.test(
        k
      )
    )
      colors[k] = v
  return {
    base: (theme.type === 'light' ? 'vs' : theme.type === 'hc' ? 'hc-black' : 'vs-dark') as
      'vs' | 'vs-dark' | 'hc-black',
    inherit: true,
    rules,
    colors
  }
}
