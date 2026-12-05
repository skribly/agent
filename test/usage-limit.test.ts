/*
 * The usage-limit notice: the Claude Code and Codex limit sentences, the reset time read from them and the cases that
 * must stay quiet.
 */
import { describe, expect, it } from 'vitest'
import { parseUsageLimit, sameLimit } from '../src/shared/usage-limit'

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
