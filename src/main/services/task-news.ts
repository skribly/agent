/*
 * Joins starting a task with the agent's "only what's new" text.
 *
 * When an agent session is started on a task, the task's latest copy is saved in the task folder (only if it is not older
 * than the copy the watcher already saved), the watcher learns the snapshot, and what the agent has not seen yet is
 * written to NEWS.md in the task folder, which moves the agent's marker. A local task, a task without detail and any failure give no news and
 * never stop the start.
 */
import fs from 'node:fs'
import type { Task } from '@shared/types'
import { readTicket, saveTicket, takeAgentNews } from './ticket-seen'

export async function agentNewsFor(dir: string, task: Task): Promise<boolean> {
  try {
    if (task.trackerKind === 'local' || task.trackerId === 'local' || !fs.existsSync(dir)) return false
    const detailed = task.description !== undefined || task.comments !== undefined
    const have = readTicket(dir)
    const stale = have && Date.parse(have.updated) > Date.parse(task.updated)
    if (detailed && !stale) saveTicket(dir, task)
    const watch = await import('./tracker-watch')
    if (detailed && !stale) watch.seedTicket(task)
    return takeAgentNews(dir, watch.trackerMe(task.trackerId))
  } catch {
    return false
  }
}
