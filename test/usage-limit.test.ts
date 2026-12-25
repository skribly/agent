/*
 * The usage-limit notice: the Claude Code and Codex limit sentences, the reset time read from them and the cases that
 * must stay quiet, and the moment of the reset worked out from the agent's words.
 */
import { describe, expect, it } from 'vitest'
import { parseUsageLimit, resetTime, sameLimit } from '../src/shared/usage-limit'

const screen = (...tail: string[]): string[] => [...Array.from({ length: 30 }, (_, i) => `line ${i}`), ...tail]

describe('usage limit', () => {
  it('reads the Claude Code sentences', () => {
    expect(parseUsageLimit(screen('  ⎿  5-hour limit reached ∙ resets 3pm', '', '> '), 'claude')).toEqual({
      resets: '3pm'
    })
    expect(
      parseUsageLimit(screen('│ Claude usage limit reached. Your limit will reset at 3pm (Europe/Warsaw). │'), 'claude')
    ).toEqual({ resets: '3pm (Europe/Warsaw)' })
    expect(parseUsageLimit(screen('Weekly limit reached ∙ resets Mon 9am'), 'claude')).toEqual({ resets: 'Mon 9am' })
    expect(parseUsageLimit(screen('Claude AI usage limit reached|1751234400'), 'claude')).toEqual({
      at: 1_751_234_400_000
    })
  })

  it('reads Codex and follows the sentence onto the next line', () => {
    expect(
      parseUsageLimit(screen("■ You've hit your usage limit. Upgrade to Pro or", 'try again at 3:05 PM.'), 'codex')
    ).toEqual({ resets: '3:05 PM' })
    expect(parseUsageLimit(screen("You've hit your usage limit. Try again in 2 hours."), 'codex')).toEqual({
      resets: '2 hours'
    })
  })

  it('reports a limit without a reset as an empty notice', () => {
    expect(parseUsageLimit(screen('Claude usage limit reached.'), 'claude')).toEqual({})
  })

  it('stays quiet for other agents, a plain screen and a sentence that scrolled up', () => {
    expect(parseUsageLimit(screen('5-hour limit reached ∙ resets 3pm'), 'gemini')).toBeUndefined()
    expect(parseUsageLimit(screen('> fix the tests'), 'claude')).toBeUndefined()
    expect(parseUsageLimit(['5-hour limit reached ∙ resets 3pm', ...screen()], 'claude')).toBeUndefined()
    expect(parseUsageLimit(screen('anything'), undefined)).toBeUndefined()
    expect(parseUsageLimit(screen('The retry limit reached 5, so it stops at 3pm.'), 'claude')).toBeUndefined()
    expect(parseUsageLimit(screen('connection limit reached'), 'codex')).toBeUndefined()
  })

  it('compares two notices', () => {
    expect(sameLimit(undefined, undefined)).toBe(true)
    expect(sameLimit({}, undefined)).toBe(false)
    expect(sameLimit({ resets: '3pm' }, { resets: '3pm' })).toBe(true)
    expect(sameLimit({ resets: '3pm' }, { resets: '4pm' })).toBe(false)
  })
})

describe('the moment of the reset', () => {
  const now = Date.parse('2026-12-24T12:00:00Z')
  const iso = (resets: string): string | undefined => {
    const time = resetTime({ resets }, now)
    return time === undefined ? undefined : new Date(time).toISOString()
  }

  it('takes the next clock time in the named zone', () => {
    expect(iso('3pm (Europe/Warsaw)')).toBe('2026-12-24T14:00:00.000Z')
    expect(iso('12pm (Europe/Warsaw)')).toBe('2026-12-25T11:00:00.000Z')
    expect(iso('12am (UTC)')).toBe('2026-12-25T00:00:00.000Z')
    expect(iso('15:30 (America/New_York)')).toBe('2026-12-24T20:30:00.000Z')
  })

  it('follows the summer time change', () => {
    const before = Date.parse('2026-03-28T20:00:00Z')
    expect(resetTime({ resets: '9am (Europe/Warsaw)' }, before)).toBe(Date.parse('2026-03-29T07:00:00Z'))
  })

  it('takes the named day', () => {
    expect(iso('Mon 9am (UTC)')).toBe('2026-12-28T09:00:00.000Z')
    expect(iso('Dec 26 at 3pm (UTC)')).toBe('2026-12-26T15:00:00.000Z')
    expect(iso('Jan 1, 8am (UTC)')).toBe('2027-01-01T08:00:00.000Z')
    expect(iso('Mar 1 at 3pm (UTC)')).toBeUndefined()
  })

  it('uses the zone of the computer when none is named', () => {
    const time = new Date(resetTime({ resets: '3:05 PM' }, now) ?? 0)
    expect([time.getHours(), time.getMinutes()]).toEqual([15, 5])
    expect(time.getTime()).toBeGreaterThan(now)
  })

  it('counts a duration from the moment the limit was seen', () => {
    expect(iso('2 hours')).toBe('2026-12-24T14:00:00.000Z')
    expect(iso('1 day 2 hours 5 minutes')).toBe('2026-12-25T14:05:00.000Z')
    expect(iso('3h 20m')).toBe('2026-12-24T15:20:00.000Z')
  })

  it('keeps the epoch form and gives nothing for words it does not know', () => {
    expect(resetTime({ at: 5 }, now)).toBe(5)
    expect(resetTime({}, now)).toBeUndefined()
    for (const text of ['3', '25:00', '13pm', '3pm (Nowhere/City)', 'soon 5', '400 days', '0 hours'])
      expect(iso(text)).toBeUndefined()
  })
})
