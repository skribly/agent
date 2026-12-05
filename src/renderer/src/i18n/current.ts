/*
 * Stores the current interface language and its synchronous text resolver.
 * It is used by formatting and other pure modules that cannot depend on the renderer bridge.
 *
 * The current language without a dependency on the main process bridge, so pure modules (format.ts, tests)
 * can import it. The Intl locale is pl-PL for Polish and the language code otherwise. Translation of texts
 * from code (charts, formatting) does not wait; a missing dictionary entry means the Polish original. The raw
 * lookup gives an entry as stored, such as the ICU plural message of a counted noun. Every text produced from code
 * remembers its Polish original (originOf), so the DOM translator can still translate it after the next language
 * switch, when a component that rendered it once has not rendered again.
 */

let lang = 'pl'
let resolver: (text: string) => string = (t) => t
let raw: (key: string) => string | undefined = () => undefined

export const currentLanguage = (): string => lang

export const currentLocale = (): string => (lang === 'pl' ? 'pl-PL' : lang)

const origins = new Map<string, string>()

export const noteOrigin = (shown: string, original: string): string => {
  if (shown !== original && origins.size < 20_000) origins.set(shown, original)
  return shown
}

export const originOf = (shown: string): string | undefined => origins.get(shown)

export const tr = (text: string): string => (lang === 'pl' ? text : noteOrigin(resolver(text), text))

export const entry = (key: string): string | undefined => (lang === 'pl' ? undefined : raw(key))

export function setCurrent(
  next: string,
  resolve: (text: string) => string,
  lookupRaw: (key: string) => string | undefined = () => undefined
): void {
  lang = next
  resolver = resolve
  raw = lookupRaw
}
