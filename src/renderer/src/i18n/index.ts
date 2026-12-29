/*
 * Coordinates runtime language selection, translation dictionaries, caching, and downloads.
 * It is used by the application to apply interface translations and report their status.
 *
 * Polish is the source and needs no dictionary. An installed language (English, a shipped file or a user language)
 * is English overlaid with its own texts and then the user's fixes, so English fills every gap; it works offline and
 * sends nothing anywhere, English included, as the privacy sheet promises: a text no file has stays in Polish.
 * Any other language is translated by machine on the fly: missing texts are collected, fetched in chunks and cached.
 * The page gets lang and dir (rtl for Arabic, Hebrew, Persian and the other right-to-left scripts), so the layout
 * mirrors through logical CSS properties. A user language saved in Settings is applied at once, without a restart.
 * A late answer for a language the user has already left never touches the status of the new one.
 */

import { useEffect } from 'react'
import { create } from 'zustand'
import { isLangCode, normalizeKey } from '@shared/i18n'
import type { UserLanguage } from '@shared/types'
import { isRtl, isShipped, resolveUiLanguage, SHIPPED_LANGUAGES, SYSTEM_LANGUAGE } from '@shared/ui-language'
import { api } from '../lib/api'
import { originOf, setCurrent } from './current'
import { DomTranslator } from './dom'
import { loadLocale } from './locales'
import { lookupIn } from './lookup'

export type LanguageKind = 'source' | 'installed' | 'user' | 'machine'

export interface I18nStatus {
  lang: string
  kind: LanguageKind
  total: number
  done: number
  downloading: boolean
  offline: boolean
  waiting: number
}

export const useI18n = create<I18nStatus>(() => ({
  lang: 'pl',
  kind: 'source',
  total: 0,
  done: 0,
  downloading: false,
  offline: false,
  waiting: 0
}))

export const useUserLanguages = create<{ list: UserLanguage[]; loaded: boolean }>(() => ({ list: [], loaded: false }))

export const userLanguageOf = (code: string): UserLanguage | undefined =>
  useUserLanguages.getState().list.find((l) => l.code === code)

export function languageKind(code: string): LanguageKind {
  if (code === 'pl') return 'source'
  if (code === 'en' || isShipped(code)) return 'installed'
  return userLanguageOf(code) ? 'user' : 'machine'
}

export const installedCodes = (list: UserLanguage[] = useUserLanguages.getState().list): string[] => [
  ...SHIPPED_LANGUAGES,
  ...list.map((l) => l.code).filter((c) => !isShipped(c))
]

let lang = 'pl'
let network = false
let dict = new Map<string, string>()
let bundledDict = new Map<string, string>()
let bundledValues = new Set<string>()
let englishWords = new Set<string>()
const POLISH_LETTER = /[ąćęłńóśźż]/i
const wordsOf = (text: string): string[] => (text.match(/\p{L}{2,}/gu) ?? []).map((w) => w.toLowerCase())
const alreadyEnglish = (key: string): boolean =>
  lang === 'en' && !POLISH_LETTER.test(key) && wordsOf(key).every((w) => englishWords.has(w))
const pending = new Set<string>()
const failed = new Set<string>()
let flushTimer: ReturnType<typeof setTimeout> | undefined
let flushing = false
let generation = 0

export const lookup = (key: string): string | undefined =>
  (bundledDict.size ? lookupIn(bundledDict, key) : undefined) ??
  (bundledValues.has(key) ? key : undefined) ??
  lookupIn(dict, key)

const rawLookup = (key: string): string | undefined => dict.get(key)

function resolveText(text: string): string {
  const key = normalizeKey(text)
  const t = lookup(key)
  if (t === undefined) {
    request([key])
    return text
  }
  return t
}

export const shownText = (text: string): string => (lang === 'pl' ? text : (lookup(normalizeKey(text)) ?? text))

export { currentLanguage, currentLocale, tr } from './current'

const translator = new DomTranslator(lookup, (keys) => request(keys), originOf)

function request(keys: string[]): void {
  if (!network) return
  let added = false
  for (const k of keys) {
    if (!dict.has(k) && !failed.has(k) && !pending.has(k) && !alreadyEnglish(k)) {
      pending.add(k)
      added = true
    }
  }
  if (!added) return
  clearTimeout(flushTimer)
  flushTimer = setTimeout(() => void flush(), 250)
}

const CHUNK = 60

let retryTimer: ReturnType<typeof setTimeout> | undefined
function scheduleRetry(): void {
  if (retryTimer) return
  retryTimer = setTimeout(() => {
    retryTimer = undefined
    failed.clear()
    if (network) translator.refresh()
  }, 60_000)
}

async function flush(): Promise<void> {
  if (network) useI18n.setState({ waiting: pending.size })
  if (flushing || !network || !pending.size) return
  const gen = generation
  const target = lang
  if (!navigator.onLine) {
    useI18n.setState({ offline: true, downloading: false, waiting: pending.size })
    return
  }
  flushing = true
  const batch = [...pending]
  useI18n.setState({ downloading: true, total: batch.length, done: 0, offline: false })
  let got = 0
  const step = async (i: number): Promise<void> => {
    if (i >= batch.length) return
    const chunk = batch.slice(i, i + CHUNK)
    const res = await api.i18nTranslate(target, chunk)
    if (gen !== generation) return
    for (const [k, v] of Object.entries(res)) dict.set(k, v)
    got += Object.keys(res).length
    for (const k of chunk) pending.delete(k)
    const left = chunk.filter((k) => !(k in res))
    if (left.length) {
      const online = await api.i18nOnline().catch(() => false)
      if (gen !== generation) return
      if (online) {
        left.forEach((k) => failed.add(k))
        scheduleRetry()
      } else {
        left.forEach((k) => pending.add(k))
        batch.slice(i + CHUNK).forEach((k) => pending.add(k))
        useI18n.setState({ offline: true, downloading: false, waiting: pending.size })
        translator.refresh()
        return
      }
    }
    useI18n.setState({ done: Math.min(batch.length, i + chunk.length), waiting: pending.size })
    if (got) translator.refresh()
    await step(i + CHUNK)
  }
  try {
    await step(0)
  } catch {
    const offline = !navigator.onLine || !(await api.i18nOnline().catch(() => false))
    if (gen === generation) useI18n.setState({ offline })
  } finally {
    flushing = false
    if (gen === generation) {
      useI18n.setState({ downloading: false, waiting: pending.size })
      if (pending.size && !useI18n.getState().offline) flushTimer = setTimeout(() => void flush(), 250)
    }
  }
}

const loadEnglish = (): Promise<Record<string, string>> => loadLocale('en')

function setDocument(code: string): void {
  document.documentElement.lang = code
  document.documentElement.dir = isRtl(code) ? 'rtl' : 'ltr'
}

export async function setLanguage(next: string, opts: { force?: boolean } = {}): Promise<void> {
  const code = next && isLangCode(next) ? next : 'pl'
  if (!opts.force && code === lang && (code === 'pl' || translator.running)) return
  generation++
  lang = code
  const kind = languageKind(code)
  network = kind === 'machine'
  setCurrent(code, resolveText, rawLookup)
  pending.clear()
  failed.clear()
  clearTimeout(flushTimer)
  setDocument(code)
  useI18n.setState({ lang: code, kind, total: 0, done: 0, downloading: false, offline: false, waiting: 0 })
  if (code === 'pl') {
    dict = new Map()
    bundledDict = new Map()
    bundledValues = new Set()
    englishWords = new Set()
    translator.stop()
    return
  }
  const gen = generation
  const own = userLanguageOf(code)?.strings ?? {}
  const installed = kind !== 'machine'
  const none: Record<string, string> = {}
  const [english, shipped, cached] = await Promise.all([
    installed ? loadEnglish() : none,
    installed && code !== 'en' ? loadLocale(code) : none,
    network ? api.i18nCache(code).catch(() => none) : none
  ])
  if (gen !== generation) return
  const bundled: Record<string, string> = { ...english, ...shipped, ...own }
  dict = new Map(Object.entries({ ...cached, ...bundled }))
  bundledDict = new Map(Object.entries(bundled))
  bundledValues = new Set([...Object.values(english), ...Object.values(shipped), ...Object.values(own)])
  englishWords = new Set(Object.values(english).flatMap(wordsOf))
  translator.setLookup(lookup)
  if (translator.running) translator.stop()
  translator.start(document.body)
}

export async function refreshTranslations(): Promise<void> {
  const code = lang
  if (languageKind(code) !== 'machine') return
  await api.i18nClear(code)
  translator.stop()
  await setLanguage(code, { force: true })
}

export async function loadUserLanguages(): Promise<UserLanguage[]> {
  const list = await api.i18nUserLanguages().catch(() => [] as UserLanguage[])
  useUserLanguages.setState({ list, loaded: true })
  return list
}

export async function userLanguagesChanged(code?: string): Promise<void> {
  await loadUserLanguages()
  if (!code || code === lang) {
    translator.stop()
    await setLanguage(lang, { force: true })
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    useI18n.setState({ offline: false })
    void flush()
  })
  window.addEventListener('offline', () => {
    if (network && pending.size) useI18n.setState({ offline: true })
  })
}

export const systemLocales = (): readonly string[] =>
  navigator.languages?.length ? navigator.languages : [navigator.language]

export function useLanguage(language: string | undefined): void {
  useI18n((s) => s.lang)
  const users = useUserLanguages((s) => s.list)
  const ready = useUserLanguages((s) => s.loaded)
  useEffect(() => {
    void loadUserLanguages()
  }, [])
  useEffect(() => {
    if (!language) return
    if (!ready && language !== 'pl' && !isShipped(language) && language !== SYSTEM_LANGUAGE) return
    const apply = () => void setLanguage(resolveUiLanguage(language, systemLocales(), installedCodes(users)))
    apply()
    if (language !== SYSTEM_LANGUAGE) return
    window.addEventListener('languagechange', apply)
    return () => window.removeEventListener('languagechange', apply)
  }, [language, users, ready])
}
