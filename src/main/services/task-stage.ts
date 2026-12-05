/*
 * Starts one stage of a task (plan, implement per plan, review, end-to-end tests, estimate, comment draft, merge
 * request draft) in a fresh agent session, and tells the renderer what it needs to suggest a model.
 *
 * - The task folder is prepared the same way as at a start (TASK.md, STATE.md, meta.json), so a stage works on a task
 *   that was only fetched.
 * - Read-only stages run in the main project folder and never switch branches; the others run where the task lives
 *   (its worktree when it has one that still exists, else the main folder), also without switching branches.
 * - Model and effort come from the renderer, which shows the suggestion and lets the person change it. Both are checked
 *   against the patterns of shared/task-stages.ts; anything else is dropped.
 * - The instruction names files only. Tracker text stays in the files and never reaches the command line.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { TaskStageInfo, TaskStageStart, TerminalInfo } from '@shared/types'
import { isStageId, parseTaskSize, stageDef, stagePrompt, validEffort, validModel } from '@shared/task-stages'
import { getProject } from './projects'
import { createTerminal } from './pty'
import { prepareTask, readTaskMeta, safeKey, taskDir } from './tasks'
import { worktreeList } from './worktrees'

const isDir = (dir?: string): dir is string => {
  try {
    return Boolean(dir) && fs.statSync(dir as string).isDirectory()
  } catch {
    return false
  }
}

const real = (dir: string): string => {
  try {
    return fs.realpathSync(dir)
  } catch {
    return path.resolve(dir)
  }
}

export async function registeredWorktree(projectId: string, dir?: string): Promise<string | undefined> {
  if (!isDir(dir)) return undefined
  const trees = await worktreeList(projectId).catch(() => [])
  const wanted = real(dir)
  return trees.some((w) => !w.main && real(w.path) === wanted) ? dir : undefined
}

export async function taskStageInfo(key: string, projectId: string): Promise<TaskStageInfo> {
  const dir = taskDir(getProject(projectId).path, key)
  const state = path.join(dir, 'STATE.md')
  const meta = readTaskMeta(dir)
  const text = fs.existsSync(state) ? fs.readFileSync(state, 'utf8') : ''
  const size = parseTaskSize(text)
  const worktree = await registeredWorktree(projectId, meta?.worktree)
  return {
    started: fs.existsSync(path.join(dir, 'TASK.md')),
    spec: fs.existsSync(path.join(dir, 'SPEC.md')),
    ...(size ? { size } : {}),
    ...(meta?.branch ? { branch: meta.branch } : {}),
    ...(worktree ? { worktree } : {})
  }
}

export async function runTaskStage(opts: TaskStageStart): Promise<{ terminal: TerminalInfo; dir: string }> {
  if (!isStageId(opts.stage) || (opts.stage as string) === 'start') throw new Error('Nieznany etap zadania.')
  const project = getProject(opts.projectId)
  const def = stageDef(opts.stage)
  const dir = await prepareTask(project, opts.task, opts.agent)
  if (def.draft) fs.mkdirSync(path.join(dir, 'drafts'), { recursive: true })
  const meta = readTaskMeta(dir)
  const tree = def.readOnly ? undefined : await registeredWorktree(project.id, meta?.worktree)
  const cwd = tree || project.path
  const rel = path.relative(project.path, dir).replace(/\\/g, '/')
  const base = project.config.baseBranch
  const terminal = await createTerminal({
    kind: opts.agent,
    cwd,
    projectId: project.id,
    taskKey: opts.task.key,
    title: `${opts.task.key} · ${def.label}`,
    worktree: cwd !== project.path ? meta?.branch : undefined,
    model: validModel(opts.model) ? opts.model : undefined,
    effort: validEffort(opts.effort) ? opts.effort : undefined,
    prompt: stagePrompt(opts.stage, {
      key: safeKey(opts.task.key),
      rel,
      baseBranch: base && /^[\w./-]{1,100}$/.test(base) ? base : undefined,
      commitTemplate: project.config.commitTemplate
    })
  })
  return { terminal, dir }
}
