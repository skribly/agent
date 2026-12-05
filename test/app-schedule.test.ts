/*
 * Tests for schedules that start work at a set time: valid clock and daily triggers, and whether a schedule is due
 * given the current time and the last run.
 */
import { describe, expect, it } from 'vitest'
import { isClockDue, parseSchedule, parseSchedules, parseTime } from '../src/shared/app-schedule'

const local = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m, d, h, min, 0, 0)

describe('app schedules', () => {
  it('parses a daily time and a one-shot timestamp', () => {
    expect(parseTime('9:05')).toBe('09:05')
    expect(parseTime('24:01')).toBeUndefined()
    const once = parseSchedule({
      id: 's1',
      trigger: { kind: 'at', at: '2026-11-29T10:00:00.000Z' },
      action: { kind: 'pipeline', projectId: 'p1', pipelineId: 'plan', goal: 'Ship' }
    })
    expect(once?.trigger).toEqual({ kind: 'at', at: '2026-11-29T10:00:00.000Z' })
    expect(parseSchedules([once, once]).map((s) => s.id)).toEqual(['s1'])
  })

  it('fires a one-shot trigger once and a daily trigger once a day after the time', () => {
    const once = parseSchedule({
      id: 's1',
      trigger: { kind: 'at', at: '2026-11-29T10:00:00.000Z' },
      action: { kind: 'agent', projectId: 'p1', agent: 'claude', prompt: 'Check' }
    })
    expect(once && isClockDue(once, new Date('2026-11-29T09:59:00.000Z'))).toBe(false)
    expect(once && isClockDue(once, new Date('2026-11-29T10:00:00.000Z'))).toBe(true)
    if (!once) throw new Error('expected a one-shot schedule')
    once.lastRunAt = '2026-11-29T10:00:00.000Z'
    expect(isClockDue(once, new Date('2026-11-29T11:00:00.000Z'))).toBe(false)

    const daily = parseSchedule({
      id: 's2',
      trigger: { kind: 'daily', time: '18:30' },
      action: { kind: 'task-stage', projectId: 'p1', taskKey: 'SKR-1', stage: 'review', agent: 'claude' }
    })
    expect(daily && isClockDue(daily, local(2026, 10, 29, 18, 29))).toBe(false)
    expect(daily && isClockDue(daily, local(2026, 10, 29, 18, 30))).toBe(true)
    if (!daily) throw new Error('expected a daily schedule')
    daily.lastRunAt = local(2026, 10, 29, 18, 31).toISOString()
    expect(isClockDue(daily, local(2026, 10, 29, 19, 0))).toBe(false)
    expect(isClockDue(daily, local(2026, 10, 30, 18, 30))).toBe(true)
  })
})
