/*
 * Display language choice shared by the main process and the renderer.
 *
 * Settings.language holds a language code or the value 'system', which follows the operating system. Polish is the
 * source of every text and English the reference; the other installed languages ship as reviewed files next to
 * en.json (src/renderer/src/i18n/locales). A user language (a file the user imported or edited, kept in the data
 * folder) counts as installed too. Any other code is translated by machine on the fly. Following the system picks the
 * first preferred system language that is installed, by its full tag and then by its base language (de-AT finds de,
 * pt-PT finds pt-BR); Traditional Chinese never falls back to Simplified. Nothing installed means English, never a
 * surprise download of machine translations. Right-to-left scripts are known by their base language.
 */

export const SYSTEM_LANGUAGE = 'system'

export const SOURCE_LANGUAGE = 'pl'

export const SHIPPED_LANGUAGES = ['pl', 'en', 'de', 'es', 'fr', 'it', 'pt-BR', 'uk', 'cs', 'ja', 'zh-CN', 'ar'] as const

export const MENU_LANGUAGES = [...SHIPPED_LANGUAGES, SYSTEM_LANGUAGE] as const

const RTL = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'yi', 'dv', 'ug', 'ckb', 'iw'])

export const baseOf = (code: string): string => code.toLowerCase().split('-')[0]

export const isRtl = (code: string): boolean => RTL.has(baseOf(code))

export const isShipped = (code: string): boolean => (SHIPPED_LANGUAGES as readonly string[]).includes(code)

const TRADITIONAL = /^zh-(hant|tw|hk|mo)\b/i

export function matchLanguage(locale: string, available: readonly string[]): string | undefined {
  const want = locale.trim().replace(/_/g, '-').toLowerCase()
  if (!want) return undefined
  const exact = available.find((code) => code.toLowerCase() === want)
  if (exact) return exact
  const base = baseOf(want)
  const traditional = TRADITIONAL.test(want)
  return available.find((code) => {
    if (baseOf(code) !== base) return false
    if (base !== 'zh') return true
    return TRADITIONAL.test(code) === traditional
  })
}

export function resolveUiLanguage(
  setting: string | undefined,
  systemLocales: string | readonly string[] | undefined,
  available: readonly string[] = SHIPPED_LANGUAGES
): string {
  if (!setting) return SOURCE_LANGUAGE
  if (setting !== SYSTEM_LANGUAGE) return setting
  const locales = typeof systemLocales === 'string' ? [systemLocales] : (systemLocales ?? [])
  for (const locale of locales) {
    const found = matchLanguage(locale, available)
    if (found) return found
  }
  return 'en'
}

export const fillPlaceholders = (text: string, args: ReadonlyArray<string | number>): string =>
  text.replace(/\{(\d+)\}/g, (m, i: string) => (args[Number(i)] !== undefined ? String(args[Number(i)]) : m))
