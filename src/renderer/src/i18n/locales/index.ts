/*
 * The shipped translations, loaded on demand: each language is its own chunk, fetched only when it is chosen, so the
 * window starts with none of them. Keys are the Polish texts of the code, as in en.json; the main process imports
 * this map too, for the tray, the menus and the notifications. A language added here must also be listed in
 * SHIPPED_LANGUAGES (src/shared/ui-language.ts) and pass the file check (test/i18n-locales.test.ts).
 */

type Dictionary = Record<string, string>
type Loader = () => Promise<{ default: Dictionary }>

export const LOCALE_LOADERS: Record<string, Loader> = {
  en: () => import('../en.json'),
  de: () => import('./de.json'),
  es: () => import('./es.json'),
  fr: () => import('./fr.json'),
  it: () => import('./it.json'),
  'pt-BR': () => import('./pt-BR.json'),
  uk: () => import('./uk.json'),
  cs: () => import('./cs.json'),
  ja: () => import('./ja.json'),
  'zh-CN': () => import('./zh-CN.json'),
  ar: () => import('./ar.json')
}

const loaded = new Map<string, Promise<Dictionary>>()

export function loadLocale(code: string): Promise<Dictionary> {
  const loader = LOCALE_LOADERS[code]
  if (!loader) return Promise.resolve({})
  let pending = loaded.get(code)
  if (!pending) {
    pending = loader().then((m) => m.default)
    loaded.set(code, pending)
  }
  return pending
}
