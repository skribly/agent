/*
 * Display language in the main process.
 *
 * mt() translates a Polish source text for the language chosen in Settings (or the system language). An installed
 * language is English overlaid with its shipped file and the user's own texts, so English fills every gap; a user
 * language without a shipped file works the same way. Any other language comes from the machine translation cache
 * that the renderer has already filled. A shipped file is loaded when its language is chosen, so mt() answers in
 * English (or from the cache) for the moment before it arrives. onUiLanguageChange() lets the tray and the application
 * menu rebuild themselves, and uiLanguageChanged() must be called whenever Settings.language or a user language is
 * written.
 */
import { app } from 'electron'
import { isShipped, resolveUiLanguage, SHIPPED_LANGUAGES } from '@shared/ui-language'
import en from '../../renderer/src/i18n/en.json'
import { loadLocale } from '../../renderer/src/i18n/locales'
import { translateText } from '../ui-text'
import { i18nCache } from './i18n'
import { getSettings } from './settings'
import { userLanguage, userLanguages } from './user-languages'

const english = en as Record<string, string>
const shipped = new Map<string, Record<string, string>>()
const cached = new Map<string, Map<string, string>>()

const dictionaries = (lang: string): Map<string, string> | undefined => {
  let dict = cached.get(lang)
  if (dict) return dict
  const own = userLanguage(lang)?.strings
  if (lang === 'en' || isShipped(lang) || own) {
    dict = new Map(Object.entries({ ...english, ...shipped.get(lang), ...own }))
  } else {
    try {
      dict = new Map(Object.entries(i18nCache(lang)))
    } catch {
      dict = new Map()
    }
  }
  cached.set(lang, dict)
  return dict
}

export const installedLanguages = (): string[] => [
  ...SHIPPED_LANGUAGES,
  ...userLanguages()
    .map((l) => l.code)
    .filter((code) => !isShipped(code))
]

const systemLocales = (): string[] => [...(app.getPreferredSystemLanguages?.() ?? []), app.getLocale?.() ?? '']

export const uiLanguage = (): string => resolveUiLanguage(getSettings().language, systemLocales(), installedLanguages())

export const mt = (text: string, ...args: Array<string | number>): string =>
  translateText(uiLanguage(), dictionaries, text, args)

const listeners = new Set<() => void>()

export function onUiLanguageChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

async function loadShipped(lang: string): Promise<void> {
  if (lang === 'pl' || lang === 'en' || !isShipped(lang) || shipped.has(lang)) return
  try {
    shipped.set(lang, await loadLocale(lang))
    cached.delete(lang)
  } catch {
    shipped.set(lang, {})
  }
}

async function reload(): Promise<void> {
  const now = uiLanguage()
  await loadShipped(now)
  if (uiLanguage() !== now) return
  for (const listener of listeners) {
    try {
      listener()
    } catch {
      continue
    }
  }
}

export function uiLanguageChanged(): void {
  cached.clear()
  reload().catch(() => undefined)
}

export function initUiLanguage(): void {
  reload().catch(() => undefined)
}
