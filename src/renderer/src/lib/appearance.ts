/*
 * The look every window of the app shares: the theme, the accessibility settings, the number and date formats and the
 * hiding of private data from Settings, kept up to date when the settings or the system change. Used by the main window (App.tsx) and by a session
 * in its own window (SessionWindow.tsx).
 */
import { useEffect } from 'react'
import { forcedTheme } from '@shared/accessibility'
import { isBuiltinThemeId, resolveTheme } from '@shared/themes'
import { useApp } from '../store/app'
import { applyAccessibility } from './accessibility'
import { api, on } from './api'
import { setFormats } from './format'
import { setMask } from './mask'
import { applyTheme, builtinTheme } from './theme'

function follow(query: string, change: (matches: boolean) => void): () => void {
  const media = window.matchMedia(query)
  const listener = () => change(media.matches)
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}

export function useAppearance(): void {
  const { settings, systemDark, systemContrast, systemReducedMotion, set } = useApp()
  const masked = settings?.maskPrivate === true
  useEffect(() => setMask(masked), [masked])

  useEffect(() => {
    const offs = [
      on('theme:system', (p) => set({ systemDark: p.dark })),
      on('settings:changed', (p) => set({ settings: p })),
      follow('(prefers-color-scheme: dark)', (matches) => set({ systemDark: matches })),
      follow('(prefers-contrast: more)', (matches) => set({ systemContrast: matches })),
      follow('(prefers-reduced-motion: reduce)', (matches) => set({ systemReducedMotion: matches }))
    ]
    return () => offs.forEach((off) => off())
  }, [set])

  useEffect(() => {
    if (!settings) return
    const forced = forcedTheme(settings.accessibility)
    const resolved = forced || resolveTheme(settings.theme, systemDark, systemContrast)
    const chosen = resolved === 'light' ? settings.lightTheme : settings.darkTheme
    const imported = settings.customThemes && !forced && !isBuiltinThemeId(chosen) ? chosen : undefined
    void (imported ? api.themeLoad(imported).catch(() => undefined) : Promise.resolve(undefined)).then((theme) => {
      applyTheme(resolved, settings.fontSize, theme, {
        accent: settings.accent,
        density: settings.density,
        uiFont: settings.uiFont,
        sidebarWidth: settings.sidebar.width,
        chatWidth: settings.chatWidth
      })
      set({ theme: theme || builtinTheme(resolved) })
      return theme
    })
  }, [settings, systemDark, systemContrast, set])

  useEffect(() => {
    if (settings) applyAccessibility(settings.accessibility, systemReducedMotion)
  }, [settings, systemReducedMotion])

  useEffect(() => {
    if (settings) setFormats(settings.formats)
  }, [settings])
}
