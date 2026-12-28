/*
 * The Recent work card: the tasks agents worked on during the last working day that had sessions, each with its last
 * session and a recommendation (resume it, or start fresh from the state file when it is large and old).
 *
 * - Read only apart from two small preferences in the data folder: the day whose card was dismissed, and where each
 *   task last ran (terminal or chat). The agent history is read by session-history.ts; sessions are linked to tasks by
 *   shared/recent-work.ts.
 * - It runs when the card is shown, never on a timer.
 * - Resuming goes through the start queue: the last session is resumed with the agent's own resume command in its own
 *   folder, a fresh session starts in the task's worktree (only one git lists) or the project folder with an
 *   instruction that names files only.
 */
import path from 'node:path'
import type { AgentId, TerminalInfo } from '@shared/types'
import { buildRecentWork, resumePrompt, type RecentWork, type ResumeWhere, whereKey } from '@shared/recent-work'
import { validEffort, validModel } from '@shared/task-stages'
import { emit } from '../bus'
import { readJson, writeJson } from '../store'
import { getProject, listProjects } from './projects'
import { createTerminal } from './pty'
import { historyList } from './session-history'
import { registeredWorktree } from './task-stage'
import { withoutArchived } from './session-archive'
import { readLedger } from './task-ledger'
import { localTasks, readTaskMeta, safeKey } from './tasks'

interface Prefs {
  dismissedDay?: string
  where: Record<string, ResumeWhere>
}

const FILE = 'recent-work'
const prefs = (): Prefs => {
  const saved = readJson<Partial<Prefs>>(FILE, {})
  return {
    ...(typeof saved.dismissedDay === 'string' ? { dismissedDay: saved.dismissedDay } : {}),
    where: saved.where && typeof saved.where === 'object' ? saved.where : {}
  }
}
const save = (next: Prefs): void => {
  writeJson(FILE, next)
  emit('recent-work:changed', {})
}

export async function recentWork(now = Date.now()): Promise<RecentWork> {
  const projects = listProjects()
  const tasks = localTasks().flatMap((t) => {
    const project = projects.find((p) => p.id === t.projectId)
    return project
      ? [
          {
            key: t.key,
            projectId: t.projectId,
            projectPath: project.path,
            title: t.title,
            branch: t.branch,
            worktree: readTaskMeta(t.dir)?.worktree,
            rel: path.relative(project.path, t.dir).replace(/\\/g, '/')
          }
        ]
      : []
  })
  if (!tasks.length) return { dismissed: false, tasks: [] }
  const history = await historyList()
  const saved = prefs()
  return buildRecentWork({
    sessions: withoutArchived(history.sessions),
    tasks,
    ledger: readLedger(),
    projectNames: Object.fromEntries(projects.map((p) => [p.id, p.name])),
    where: saved.where,
    dismissedDay: saved.dismissedDay,
    now
  })
}

export function dismissRecentWork(day: string): void {
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) save({ ...prefs(), dismissedDay: day })
}

export function restoreRecentWork(): void {
  const { dismissedDay: _gone, ...rest } = prefs()
  save(rest)
}

export function rememberWhere(opts: { projectId: string; key: string; where: ResumeWhere }): void {
  if (opts.where !== 'terminal' && opts.where !== 'chat') return
  const current = prefs()
  save({ ...current, where: { ...current.where, [whereKey(opts.projectId, opts.key)]: opts.where } })
}

export async function freshTaskSession(opts: {
  projectId: string
  key: string
  agent: AgentId
  model?: string
  effort?: string
}): Promise<TerminalInfo> {
  const project = getProject(opts.projectId)
  const task = localTasks(project.id).find((t) => t.key === opts.key)
  if (!task) throw new Error('Tego zadania nie ma w folderze projektu.')
  const meta = readTaskMeta(task.dir)
  const tree = await registeredWorktree(project.id, meta?.worktree)
  const rel = path.relative(project.path, task.dir).replace(/\\/g, '/')
  return createTerminal({
    kind: opts.agent,
    cwd: tree || project.path,
    projectId: project.id,
    taskKey: task.key,
    title: `${task.key} · ${opts.agent}`,
    worktree: tree ? meta?.branch : undefined,
    model: validModel(opts.model) ? opts.model : undefined,
    effort: validEffort(opts.effort) ? opts.effort : undefined,
    prompt: resumePrompt(safeKey(task.key), rel)
  })
}
