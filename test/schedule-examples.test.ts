/*
 * Tests for the examples of scheduled tasks (src/shared/schedule-examples.ts).
 */
import { describe, expect, it } from 'vitest'
import { parseTime, SCHEDULE_ACTIONS, SCHEDULE_TRIGGERS } from '../src/shared/app-schedule'
import { SCHEDULE_EXAMPLES, scheduleExamples } from '../src/shared/schedule-examples'

describe('schedule examples', () => {
  it('use known triggers and actions', () => {
    for (const e of SCHEDULE_EXAMPLES) {
      expect(SCHEDULE_TRIGGERS).toContain(e.trigger)
      expect(SCHEDULE_ACTIONS).toContain(e.action)
      expect(e.trigger === 'daily' ? parseTime(e.time) : e.time).toBe(e.time)
    }
  })

  it('have different ids and a name', () => {
    expect(new Set(SCHEDULE_EXAMPLES.map((e) => e.id)).size).toBe(SCHEDULE_EXAMPLES.length)
    for (const e of SCHEDULE_EXAMPLES) expect(e.name.trim()).not.toBe('')
  })

  it('offer a pipeline example only when the project has a pipeline', () => {
    expect(scheduleExamples(true)).toHaveLength(SCHEDULE_EXAMPLES.length)
    const without = scheduleExamples(false)
    expect(without.length).toBeLessThan(SCHEDULE_EXAMPLES.length)
    expect(without.every((e) => e.action !== 'pipeline')).toBe(true)
  })
})
