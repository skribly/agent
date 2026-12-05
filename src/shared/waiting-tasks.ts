/*
 * The tasks that wait for the person, for the "Waiting for you" list next to the agent sessions. A task waits when its
 * ticket changed in the tracker and the change is not seen yet, when its work is done and only the review is left, or
 * when it is finished and not archived. One row per task, the most urgent reason wins, and a row clears itself as soon as
 * its reason is gone (the change is seen, the stage moves on, the task is archived). Pure, so the order is tested without
 * Electron.
 */
import type { LocalTask, TrackerChange } from './types'

export type WaitingReason = 'changed' | 'review' | 'finished'

export interface WaitingTask {
  key: string
  projectId: string
  title: string
  reason: WaitingReason
  since: string
}

const RANK: Record<WaitingReason, number> = { changed: 0, review: 1, finished: 2 }

export function waitingTasks(local: LocalTask[], changes: TrackerChange[]): WaitingTask[] {
  const rows: WaitingTask[] = []
  for (const task of local) {
    if (task.archived) continue
    const change = changes.find((c) => c.key === task.key)
    const base = { key: task.key, projectId: task.projectId, title: task.title }
    if (change) rows.push({ ...base, reason: 'changed', since: change.at })
    else if (task.stage === 'weryfikacja') rows.push({ ...base, reason: 'review', since: task.updated })
    else if (task.stage === 'gotowe') rows.push({ ...base, reason: 'finished', since: task.updated })
  }
  return rows.toSorted(
    (a, b) => RANK[a.reason] - RANK[b.reason] || b.since.localeCompare(a.since) || a.key.localeCompare(b.key)
  )
}
