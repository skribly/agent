/*
 * Verifies stale unsnoozed session reminder detection, skipping archived,
 * finished, and actively snoozed sessions while ordering by staleness.
 */

import { describe, expect, it } from 'vitest'
import { findStaleUnsnoozedSessions } from '../src/shared/session-stale-reminder'

const DAY = 86_400_000

describe('session-stale-reminder', () => {
  it('returns unfinished sessions idle past threshold and excludes snoozed, archived, and finished ones', () => {
    const now = 10 * DAY
    const reminders = findStaleUnsnoozedSessions(
      [
        { id: 's1', title: 'Waiting PR', status: 'waiting', updatedAt: 5 * DAY },
        { id: 's2', title: 'Snoozed', status: 'waiting', updatedAt: 2 * DAY, snoozedUntil: 12 * DAY },
        { id: 's3', title: 'Archived', status: 'paused', updatedAt: 1 * DAY, archivedAt: 2 * DAY },
        { id: 's4', title: 'Done', status: 'finished', updatedAt: 1 * DAY },
        { id: 's5', title: 'Oldest failed', status: 'failed', updatedAt: 3 * DAY },
        { id: 's6', title: 'Fresh', status: 'running', updatedAt: 9 * DAY }
      ],
      { now, thresholdDays: 3 }
    )

    expect(reminders.map((r) => r.sessionId)).toEqual(['s5', 's1'])
    expect(reminders[0].idleDays).toBe(7)
    expect(reminders[1].idleDays).toBe(5)
  })
})
