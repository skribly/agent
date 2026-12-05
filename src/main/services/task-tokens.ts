/*
 * The tokens of one task: its agent sessions (linked by shared/recent-work.ts and by the folder they ran in), each with
 * its tokens by model, the effort the app started it with and the size of its conversation, and the advice to start
 * fresh. It is read on demand when the person opens the box on the task, never on a timer. The agent files are read
 * by the usage reader and the history reader, which read metadata and token numbers only, no conversation text beyond
 * the first line kept for the title.
 */
import type { TaskTokens } from '@shared/types'
import { linkSession } from '@shared/recent-work'
import { buildTaskTokens } from '@shared/task-tokens'
import { getProject } from './projects'
import { historyList } from './session-history'
import { readLedger } from './task-ledger'
import { localTasks, readTaskMeta } from './tasks'
import { usageRootsFor } from '@shared/history-consent'
import { getHistoryConsent } from './history-consent'
import { usageSessionDetails } from './usage'

export async function taskTokens(key: string, projectId: string, now = Date.now()): Promise<TaskTokens> {
  const project = getProject(projectId)
  const local = localTasks(project.id)
  const tasks = local.map((t) => ({
    key: t.key,
    projectId: t.projectId,
    projectPath: project.path,
    title: t.title,
    branch: t.branch,
    worktree: readTaskMeta(t.dir)?.worktree
  }))
  if (!tasks.some((t) => t.key === key)) return { sessions: [], tokens: 0 }
  const ledger = readLedger()
  const history = await historyList()
  const details = await usageSessionDetails(usageRootsFor(getHistoryConsent())).catch(() => undefined)
  const mine = history.sessions.filter((s) => {
    const task = linkSession(s, tasks, ledger)
    return task?.key === key && task.projectId === project.id
  })
  return buildTaskTokens(
    mine.map((s) => ({
      agent: s.agent,
      id: s.id,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      title: s.title,
      detail: details?.get(`${s.agent}\u0000${s.id}`),
      totals: s.tokens,
      effort: ledger.find((e) => e.sessionId === s.id && e.agent === s.agent)?.effort
    })),
    now
  )
}
