/*
 * Tests the list of tasks that wait for the person: which reasons count, which wins, the order, and that a row is gone
 * once its reason is gone.
 */

import { describe, expect, it } from 'vitest'
import type { LocalTask, TrackerChange } from '../src/shared/types'
import { waitingTasks } from '../src/shared/waiting-tasks'

const task = (key: string, stage: LocalTask['stage'], extra: Partial<LocalTask> = {}): LocalTask => ({
  key,
  projectId: 'p',
  title: key,
  stage,
  dir: `/x/${key}`,
  updated: '2026-11-10T10:00:00.000Z',
  ...extra
})
const change = (key: string, at: string): TrackerChange => ({
  trackerId: 't',
  key,
  at,
  comments: [],
  descriptionChanged: false
})

describe('waitingTasks', () => {
  it('lists changes first, then reviews, then finished tasks, and skips the rest', () => {
    const rows = waitingTasks(
      [task('A', 'gotowe'), task('B', 'weryfikacja'), task('C', 'implementacja'), task('D', 'implementacja')],
      [change('D', '2026-11-12T10:00:00.000Z')]
    )
    expect(rows.map((r) => `${r.key}:${r.reason}`)).toEqual(['D:changed', 'B:review', 'A:finished'])
  })

  it('gives a task one row, the change winning over its stage', () => {
    const rows = waitingTasks([task('A', 'weryfikacja')], [change('A', '2026-11-12T10:00:00.000Z')])
    expect(rows).toHaveLength(1)
    expect(rows[0].reason).toBe('changed')
  })

  it('clears a row when the change is seen, and never lists an archived task', () => {
    const local = [task('A', 'implementacja')]
    expect(waitingTasks(local, [change('A', '2026-11-12T10:00:00.000Z')])).toHaveLength(1)
    expect(waitingTasks(local, [])).toHaveLength(0)
    expect(waitingTasks([task('B', 'gotowe', { archived: true })], [])).toHaveLength(0)
  })

  it('orders the newest first within a reason', () => {
    const rows = waitingTasks(
      [
        task('A', 'gotowe', { updated: '2026-11-01T00:00:00.000Z' }),
        task('B', 'gotowe', { updated: '2026-11-05T00:00:00.000Z' })
      ],
      []
    )
    expect(rows.map((r) => r.key)).toEqual(['B', 'A'])
  })
})
