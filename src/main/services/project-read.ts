/*
 * Read-only views of one project for the MCP tools of `skribly mcp`: the project profile, the local tasks, one task,
 * the sessions, the staged diff summary and the commit rules. Every function takes the project it is limited to and
 * nothing here changes a file, a git state or a session. A path or a task key that points outside the project is
 * refused before anything is read. Error texts are English only: the reader is an agent, not the interface.
 * The staged diff and commit rules views are the one code path for that context: the MCP tools answer with them and
 * the commit message suggestion (commit-context.ts) builds its prompt from them, so both always see the same text.
 * No electron imports, so the module is tested on fixture repositories.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { LocalTask, Project, TerminalInfo } from '@shared/types'
import { formatRules, readCommitRules, readInside, type RuleSource } from './commit-rules'
import { summarizeDiff, summarizeNames, type DiffSummary } from './diff-summary'
import { git, status } from './git'

const TEXT_CAP = 20_000

export const DEFAULT_DIFF_BUDGET = 12_000
export const MAX_DIFF_BUDGET = 40_000
export const EXAMPLE_COUNT = 20

export type ProjectRef = Pick<Project, 'name' | 'path'>

export interface StagedDiffView {
  project: string
  branch: string
  file: string | undefined
  files: string[]
  shownHunks: number
  totalHunks: number
  truncated: boolean
  summary: string
}

export interface CommitRulesView {
  project: string
  branch: string
  rules: RuleSource[]
  subjects: string[]
  text: string
}

export function clampBudget(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_DIFF_BUDGET
  return Math.max(1000, Math.min(Math.floor(n), MAX_DIFF_BUDGET))
}

export async function stagedSummary(cwd: string, budget = DEFAULT_DIFF_BUDGET, file?: string): Promise<DiffSummary> {
  const pathspec = file ? ['--', file] : []
  try {
    return summarizeDiff(
      await git(cwd, ['diff', '--cached', '--no-color', '--no-ext-diff', '--relative', '--unified=1', ...pathspec]),
      budget
    )
  } catch {
    const names = await git(cwd, ['diff', '--cached', '--name-only', '--relative', ...pathspec]).catch(() => '')
    return summarizeNames(names.split('\n').filter(Boolean), budget)
  }
}

export async function recentSubjects(cwd: string, count = EXAMPLE_COUNT): Promise<string[]> {
  const out = await git(cwd, ['log', `-${count}`, '--no-merges', '--format=%s']).catch(() => '')
  return out
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

export function renderRules(context: { rules: RuleSource[]; subjects: string[] }): string {
  const rules = context.rules.length
    ? formatRules(context.rules)
    : '(the repository states no commit rules in the files that were checked)'
  const subjects = context.subjects.length ? context.subjects.map((s) => `- ${s}`).join('\n') : '(no commits yet)'
  return `Repository commit rules:\n${rules}\n\nLast ${context.subjects.length} commit subjects, newest first, as examples of the style in use:\n${subjects}`
}

const outside = (what: string) => new Error(`${what} is outside the project, refused.`)

export function relativeInside(root: string, input: unknown): string {
  const raw = String(input ?? '').trim()
  if (!raw || raw.includes('\0')) throw new Error('Give a path inside the project.')
  const base = path.resolve(root)
  const full = path.resolve(base, raw)
  const rel = path.relative(base, full)
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel))
    throw outside(`The path "${raw}"`)
  try {
    const real = fs.realpathSync(full)
    const realBase = fs.realpathSync(base)
    if (real !== realBase && !real.startsWith(realBase + path.sep)) throw outside(`The path "${raw}"`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return rel.split(path.sep).join('/')
}

export async function projectProfile(project: Project) {
  const state = await status(project.path).catch(() => undefined)
  const rules = readCommitRules(project.path)
  return {
    id: project.id,
    name: project.name,
    path: project.path,
    addedAt: project.addedAt,
    pinned: Boolean(project.pinned),
    config: project.config,
    git: state?.isRepo
      ? {
          branch: state.branch,
          upstream: state.upstream,
          ahead: state.ahead,
          behind: state.behind,
          staged: state.files.filter((f) => f.staged).length,
          unstaged: state.files.filter((f) => !f.staged).length
        }
      : null,
    commitRuleFiles: rules.map((r) => r.file)
  }
}

const realInside = (root: string, dir: string): boolean => {
  try {
    const real = fs.realpathSync(dir)
    const realRoot = fs.realpathSync(root)
    return real === realRoot || real.startsWith(realRoot + path.sep)
  } catch {
    return false
  }
}

const ownTasks = (project: Project, tasks: LocalTask[]): LocalTask[] =>
  tasks.filter((t) => t.projectId === project.id && realInside(project.path, t.dir))

export function taskSummaries(project: Project, tasks: LocalTask[]) {
  return ownTasks(project, tasks).map((t) => ({
    key: t.key,
    title: t.title,
    stage: t.stage,
    branch: t.branch,
    next: t.next,
    updated: t.updated
  }))
}

export function taskDetail(project: Project, key: unknown, tasks: LocalTask[]) {
  const wanted = String(key ?? '').trim()
  if (!wanted) throw new Error('Give the task key.')
  if (/[\\/\0]|\.\./.test(wanted)) throw outside(`The task key "${wanted}"`)
  const task = ownTasks(project, tasks).find((t) => t.key === wanted)
  if (!task) throw new Error(`There is no task "${wanted}" in project ${project.name}.`)
  const rel = path.relative(project.path, task.dir)
  const read = (file: string) => {
    const text = readInside(project.path, path.join(rel, file))
    return text === undefined
      ? undefined
      : text.length > TEXT_CAP
        ? `${text.slice(0, TEXT_CAP)}\n[cut at ${TEXT_CAP} characters]`
        : text
  }
  return {
    key: task.key,
    title: task.title,
    stage: task.stage,
    branch: task.branch,
    next: task.next,
    updated: task.updated,
    folder: rel.split(path.sep).join('/'),
    state: read('STATE.md'),
    task: read('TASK.md')
  }
}

const inside = (dir: string, root: string): boolean => dir === root || dir.startsWith(root + path.sep)

export function projectSessions(
  project: Project,
  terminals: TerminalInfo[],
  projectName: (id?: string) => string | undefined
) {
  return terminals
    .filter((t) => t.projectId === project.id || inside(t.cwd, project.path))
    .map((t) => ({
      id: t.id,
      name: t.name,
      kind: t.kind,
      agent: t.agent,
      status: t.status,
      seen: t.seen,
      title: t.title,
      cwd: t.cwd,
      project: projectName(t.projectId) ?? project.name,
      worktree: t.worktree,
      taskKey: t.taskKey,
      startedAt: t.startedAt,
      exitCode: t.exitCode
    }))
}

export async function stagedDiffView(project: ProjectRef, file?: unknown, budget?: unknown): Promise<StagedDiffView> {
  const rel = file === undefined || file === null || file === '' ? undefined : relativeInside(project.path, file)
  const summary = await stagedSummary(project.path, clampBudget(budget), rel)
  const branch = (await status(project.path).catch(() => undefined))?.branch ?? ''
  return {
    project: project.name,
    branch,
    file: rel,
    files: summary.files,
    shownHunks: summary.shownHunks,
    totalHunks: summary.totalHunks,
    truncated: summary.truncated,
    summary: summary.text
  }
}

export async function commitRulesView(project: ProjectRef): Promise<CommitRulesView> {
  const [subjects, state] = await Promise.all([
    recentSubjects(project.path),
    status(project.path).catch(() => undefined)
  ])
  const rules = readCommitRules(project.path)
  return { project: project.name, branch: state?.branch ?? '', rules, subjects, text: renderRules({ rules, subjects }) }
}
