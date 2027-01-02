/*
 * Formats the one-line explanation for an automatic job held by Claude's subscription limit brake.
 * Kept free of React so unit tests can exercise all windows, reset dates and rounding directly.
 */

import type { LimitHold } from '@shared/limit-brake'
import { tr } from '../i18n/current'
import { clock, dateTime } from './format'

const sameLocalDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

const formatReset = (resetsAt: number | undefined, now: number): string | undefined => {
  if (resetsAt === undefined || !Number.isFinite(resetsAt)) return undefined
  const reset = new Date(resetsAt)
  if (!Number.isFinite(reset.getTime())) return undefined
  const current = new Date(now)
  return sameLocalDay(reset, current) ? clock(reset) : dateTime(reset)
}

export function formatLimitHold(hold: LimitHold, now: number = Date.now()): string {
  const percent = Math.floor(hold.usedPercent)
  const span = hold.window === 'seven_day' ? 'tydzień' : '5 h'
  const reset = formatReset(hold.resetsAt, now)
  const text =
    reset !== undefined
      ? `Czeka: limit Claude ${percent}% (${span}), reset ${reset}`
      : `Czeka: limit Claude ${percent}% (${span})`
  return tr(text)
}
