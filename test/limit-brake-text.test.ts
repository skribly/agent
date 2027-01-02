/*
 * Unit tests for the limit brake hold text helper: 5-hour and weekly windows, same-day vs other-day reset formatting,
 * unknown reset omission, rounding down and translation through the app dictionary.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_PREFERENCES } from '../src/shared/preferences'
import { setCurrent } from '../src/renderer/src/i18n/current'
import { lookupIn } from '../src/renderer/src/i18n/lookup'
import en from '../src/renderer/src/i18n/en.json'
import { clock, dateTime, setFormats } from '../src/renderer/src/lib/format'
import { formatLimitHold } from '../src/renderer/src/lib/limit-brake-text'

describe('formatLimitHold', () => {
  beforeEach(() => {
    setCurrent('pl', (t) => t)
    setFormats(DEFAULT_PREFERENCES.formats)
  })

  afterEach(() => {
    setCurrent('pl', (t) => t)
    setFormats(DEFAULT_PREFERENCES.formats)
  })

  it('formats a 5-hour hold with a same-day reset using the clock helper', () => {
    const now = new Date(2026, 3, 20, 19, 15).getTime()
    const reset = new Date(2026, 3, 20, 23, 40)
    const text = formatLimitHold({ window: 'five_hour', minutes: 300, usedPercent: 83, resetsAt: reset.getTime() }, now)
    expect(text).toBe(`Czeka: limit Claude 83% (5 h), reset ${clock(reset)}`)
  })

  it('uses date and time when a reset falls on another day', () => {
    const now = new Date(2026, 3, 20, 22, 0).getTime()
    const nextDay = new Date(2026, 3, 21, 2, 15)
    const text = formatLimitHold(
      { window: 'five_hour', minutes: 300, usedPercent: 85, resetsAt: nextDay.getTime() },
      now
    )
    expect(text).toBe(`Czeka: limit Claude 85% (5 h), reset ${dateTime(nextDay)}`)
  })

  it('formats a weekly hold with day and time when reset is on another day', () => {
    const now = new Date(2026, 3, 20, 10, 0).getTime()
    const reset = new Date(2026, 3, 24, 9, 30)
    const text = formatLimitHold(
      { window: 'seven_day', minutes: 10080, usedPercent: 92, resetsAt: reset.getTime() },
      now
    )
    expect(text).toBe(`Czeka: limit Claude 92% (tydzień), reset ${dateTime(reset)}`)
  })

  it('omits the reset part when resetsAt is unknown', () => {
    const now = new Date(2026, 3, 20, 10, 0).getTime()
    expect(formatLimitHold({ window: 'five_hour', minutes: 300, usedPercent: 83 }, now)).toBe(
      'Czeka: limit Claude 83% (5 h)'
    )
    expect(formatLimitHold({ window: 'seven_day', minutes: 10080, usedPercent: 94 }, now)).toBe(
      'Czeka: limit Claude 94% (tydzień)'
    )
  })

  it('rounds percentages down so 79.9 never reads as held at 80', () => {
    const now = new Date(2026, 3, 20, 10, 0).getTime()
    expect(formatLimitHold({ window: 'five_hour', minutes: 300, usedPercent: 79.9 }, now)).toBe(
      'Czeka: limit Claude 79% (5 h)'
    )
    expect(formatLimitHold({ window: 'five_hour', minutes: 300, usedPercent: 83.99 }, now)).toBe(
      'Czeka: limit Claude 83% (5 h)'
    )
    expect(formatLimitHold({ window: 'seven_day', minutes: 10080, usedPercent: 99.9 }, now)).toBe(
      'Czeka: limit Claude 99% (tydzień)'
    )
  })

  it('respects format preferences and translates into English', () => {
    setFormats({ date: 'iso', time: 'h23', number: 'auto' })
    const dict = new Map(Object.entries(en as Record<string, string>))
    setCurrent('en', (text) => lookupIn(dict, text) ?? text)

    const now = new Date(2026, 3, 20, 10, 0).getTime()
    const todayReset = new Date(2026, 3, 20, 23, 40)
    const laterReset = new Date(2026, 3, 24, 9, 30)

    expect(
      formatLimitHold({ window: 'five_hour', minutes: 300, usedPercent: 83.7, resetsAt: todayReset.getTime() }, now)
    ).toBe(`Waiting: Claude limit 83% (5 h), resets ${clock(todayReset)}`)
    expect(
      formatLimitHold({ window: 'seven_day', minutes: 10080, usedPercent: 91.4, resetsAt: laterReset.getTime() }, now)
    ).toBe(`Waiting: Claude limit 91% (week), resets ${dateTime(laterReset)}`)
    expect(formatLimitHold({ window: 'seven_day', minutes: 10080, usedPercent: 91.4 }, now)).toBe(
      'Waiting: Claude limit 91% (week)'
    )
  })
})
