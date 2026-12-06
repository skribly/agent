/*
 * Manages application language settings and translation of renderer text.
 * It loads and saves locale data and uses the network translation service when translations are needed.
 * Only a machine translated language goes to the translators: for Polish and every installed language (English
 * included) i18nTranslate answers from the cache and never asks the network, as the privacy sheet promises.
 */
import { net } from 'electron'
import { fetchJsonWith, isLangCode, normalizeKey, shouldTranslate, translateTexts } from '@shared/i18n'
import { isShipped } from '@shared/ui-language'
import { readJson, writeJson } from '../store'
import { netFetch, networkBlocked } from './network'
import { untilSequential } from '../sequential'

const fileOf = (lang: string): string => {
  if (!isLangCode(lang)) throw new Error(`Nieprawidłowy kod języka: ${lang}`)
  return `i18n-${lang}`
}

export const i18nCache = (lang: string): Record<string, string> => ({
  ...readJson<Record<string, string>>(fileOf(lang), {})
})

export function i18nClear(lang: string): void {
  writeJson(fileOf(lang), {})
}

export async function i18nOnline(): Promise<boolean> {
  if (networkBlocked('translation') || !net.isOnline()) return false
  return untilSequential(
    [
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=pl&tl=en&dt=t&q=tak',
      'https://api.mymemory.translated.net/get?q=tak&langpair=pl|en'
    ],
    async (url) => {
      try {
        await netFetch('translation', url, { method: 'HEAD', signal: AbortSignal.timeout(4000) })
        return true
      } catch {
        return false
      }
    }
  )
}

const queues = new Map<string, Promise<unknown>>()

export async function i18nTranslate(lang: string, texts: string[]): Promise<Record<string, string>> {
  const name = fileOf(lang)
  const keys = [...new Set(texts.map(normalizeKey))].filter(shouldTranslate)
  const result = (): Record<string, string> => {
    const cache = readJson<Record<string, string>>(name, {})
    return Object.fromEntries(keys.filter((k) => k in cache).map((k) => [k, cache[k]]))
  }
  const missing = keys.filter((k) => !(k in readJson<Record<string, string>>(name, {})))
  if (!missing.length || isShipped(lang) || networkBlocked('translation') || !net.isOnline()) return result()
  const fresh = await translateTexts(
    lang,
    missing,
    fetchJsonWith((input, init) => netFetch('translation', input as string, init), 10_000)
  )
  if (Object.keys(fresh).length) {
    const prev = queues.get(name) || Promise.resolve()
    const next = prev.then(() => writeJson(name, { ...readJson<Record<string, string>>(name, {}), ...fresh }))
    queues.set(
      name,
      next.catch(() => undefined)
    )
    await next
  }
  return result()
}
