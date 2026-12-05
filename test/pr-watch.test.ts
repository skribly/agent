/*
 * Tests of watching a pull request from a session: parse a number or URL,
 * stop on merge, close or a quiet streak, and poll only while a window is open.
 */
import { describe, expect, it } from 'vitest'
import {
  appHasOpenWindow,
  nextQuiet,
  parsePrRef,
  parsePrSnapshot,
  prWatchNotice,
  prWatchStopReason,
  PR_WATCH_QUIET_LIMIT
} from '../src/shared/pr-watch'

const open = {
  number: 12,
  title: 'Fix login',
  state: 'OPEN' as const,
  url: 'https://github.com/skribly/agent/pull/12',
  updatedAt: '2026-11-29T00:00:00Z'
}

describe('pr watch', () => {
  it('parses a number or a pull request URL', () => {
    expect(parsePrRef('12')).toBe('12')
    expect(parsePrRef('https://github.com/skribly/agent/pull/12')).toBe('12')
    expect(parsePrRef('https://github.com/skribly/agent/pull/12/files')).toBe('12')
    expect(parsePrRef('nope')).toBeUndefined()
    expect(parsePrSnapshot(open)).toEqual(open)
    expect(parsePrSnapshot({ ...open, url: 'https://example.com/other' })).toBeUndefined()
  })

  it('stops on merge, close, or a quiet streak, and only while a window is open', () => {
    expect(prWatchStopReason({ ...open, state: 'MERGED' }, 0)).toBe('ended')
    expect(prWatchStopReason({ ...open, state: 'CLOSED' }, 0)).toBe('ended')
    expect(prWatchStopReason(open, PR_WATCH_QUIET_LIMIT - 1)).toBeUndefined()
    expect(prWatchStopReason(open, PR_WATCH_QUIET_LIMIT)).toBe('quiet')
    expect(nextQuiet('OPEN:2026-11-29T00:00:00Z', open, 3)).toBe(4)
    expect(nextQuiet('OPEN:old', open, 3)).toBe(0)
    expect(appHasOpenWindow([{ visible: true, minimized: false }])).toBe(true)
    expect(
      appHasOpenWindow([
        { visible: true, minimized: true },
        { destroyed: true, visible: true }
      ])
    ).toBe(false)
    expect(prWatchNotice({ ...open, state: 'MERGED' }, 'ended')).toBe('PR #12 został zmergowany.')
  })
})
