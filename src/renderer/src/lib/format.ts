/*
 * Formats relative dates, token counts, plurals, and short dates for the active language.
 * It is used by renderer views to present localized activity and usage values.
 *
 * Dates and numbers follow the interface language: Polish has its own words (abbreviations for million and
 * thousand, "just now"), other languages use Intl (RelativeTimeFormat, compact NumberFormat), and an unknown
 * language code falls back to Polish. Full numbers get a thousands separator even for four digits, which
 * Polish omits by default. Plurals follow Intl.PluralRules: Polish picks one of the three forms of the code
 * (1 sesja, 2 sesje, 5 sesji); another language takes the ICU plural message its file holds for those three forms
 * ("{n, plural, one {# session} other {# sessions}}") and, without one, the singular or plural word of the dictionary.
 * Settings → Edytor i powiadomienia can replace the language's habits (setFormats): a fixed order of numeric dates
 * (DD.MM.YYYY, MM/DD/YYYY or ISO), a 24- or 12-hour clock and the separators of full numbers. Dates with month names
 * and short token counts keep the interface language.
 */

import { formatPlural, pluralKey, polishPlural } from '@shared/i18n-plural'
import { currentLanguage, currentLocale, entry, noteOrigin, tr } from '../i18n/current'
import {
  DEFAULT_PREFERENCES,
  numberLocale,
  numericDate,
  numericDayMonth,
  timeOptions,
  type FormatPrefs
} from '@shared/preferences'

let formats: FormatPrefs = DEFAULT_PREFERENCES.formats

export const setFormats = (next: FormatPrefs): void => {
  formats = next
}

export const numbersLocale = (): string => numberLocale(formats.number, currentLocale())

export const day = (date: Date): string => numericDate(date, formats.date, currentLocale())

export const dateTime = (date: Date): string => {
  const time = new Intl.DateTimeFormat(currentLocale(), { timeStyle: 'short', ...timeOptions(formats.time) })
  if (formats.date !== 'auto') return `${day(date)} ${time.format(date)}`
  return new Intl.DateTimeFormat(currentLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...timeOptions(formats.time)
  }).format(date)
}

export const clock = (date: Date): string =>
  new Intl.DateTimeFormat(currentLocale(), { timeStyle: 'short', ...timeOptions(formats.time) }).format(date)

const isPl = (): boolean => currentLanguage() === 'pl'

export function ago(iso?: string): string {
  if (!iso) return ''
  const diff = (Date.now() - new Date(iso).getTime()) / 1000
  if (!isPl()) {
    try {
      const rtf = new Intl.RelativeTimeFormat(currentLocale(), { numeric: 'auto' })
      if (diff < 60) return rtf.format(0, 'second')
      if (diff < 3600) return rtf.format(-Math.floor(diff / 60), 'minute')
      if (diff < 86400) return rtf.format(-Math.floor(diff / 3600), 'hour')
      const days = Math.floor(diff / 86400)
      if (days < 30) return rtf.format(-days, 'day')
      return day(new Date(iso))
    } catch {}
  }
  if (diff < 60) return 'przed chwilą'
  if (diff < 3600) return `${Math.floor(diff / 60)} min temu`
  if (diff < 86400) return `${Math.floor(diff / 3600)} godz. temu`
  const days = Math.floor(diff / 86400)
  if (days === 1) return 'wczoraj'
  if (days < 30) return `${days} dni temu`
  return formats.date === 'auto' ? new Date(iso).toLocaleDateString('pl-PL') : day(new Date(iso))
}

export const tokens = (n: number): string => {
  if (!isPl()) {
    try {
      return new Intl.NumberFormat(currentLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n)
    } catch {}
  }
  const thousands = Math.round(n / 1e3)
  if (n >= 1e6 || thousands >= 1000) {
    const millions = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    return `${millions.format(n / 1e6)} mln`
  }
  return n >= 1e3 ? `${thousands} tys.` : String(n)
}

export const count = (n: number): string => {
  try {
    return new Intl.NumberFormat(numbersLocale(), {
      useGrouping: 'always'
    } as unknown as Intl.NumberFormatOptions).format(n)
  } catch {
    return String(n)
  }
}

export const plural = (n: number, one: string, few: string, many: string): string => {
  if (isPl()) return `${n} ${polishPlural(n, one, few, many)}`
  const message = entry(pluralKey(one, few, many))
  const formatted = message ? formatPlural(message, n, currentLanguage(), count) : undefined
  return noteOrigin(formatted ?? `${n} ${tr(n === 1 ? one : many)}`, `${n} ${polishPlural(n, one, few, many)}`)
}

const asDate = (iso: string): Date => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso)
}

export const shortDay = (iso: string): string => {
  const numeric = numericDayMonth(asDate(iso), formats.date)
  if (numeric) return numeric
  try {
    return asDate(iso).toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short' })
  } catch {
    return asDate(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' })
  }
}
