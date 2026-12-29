/*
 * Reads the checked-in project actions: a `.skribly/actions.json` file in the repository that names the command
 * which prepares a new worktree (`setup`) and the one that tidies it when a task's worktree is released (`settle`).
 * It is used by the worktree pool in the main process and by the project worktree settings.
 *
 * A repository can carry any text, so its commands never run until the person trusts them in the project settings.
 * Trust is kept as the exact commands; any later change in the file needs a new confirmation. The person's own
 * setup command in the project settings always wins over the checked-in one.
 *
 * settleTree picks the linked worktree a settled session works in, so the settle command can tidy it then too; the
 * main checkout is never a target.
 */
import { cleanSetup } from './worktree-pool'
import type { ProjectConfig } from './types'

export const ACTIONS_FILE = '.skribly/actions.json'

export interface ProjectActions {
  setup?: string
  settle?: string
}

export function parseActions(text: string | undefined): ProjectActions | undefined {
  if (!text) return undefined
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const o = raw as Record<string, unknown>
  const out: ProjectActions = {}
  const setup = cleanSetup(o.setup)
  const settle = cleanSetup(o.settle)
  if (setup) out.setup = setup
  if (settle) out.settle = settle
  return out.setup || out.settle ? out : undefined
}

export function actionsKey(a: ProjectActions): string {
  return JSON.stringify([a.setup || '', a.settle || ''])
}

export function actionsTrusted(config: ProjectConfig, a: ProjectActions | undefined): boolean {
  return Boolean(a && config.actionsTrusted === actionsKey(a))
}

export function effectiveSetup(config: ProjectConfig, a: ProjectActions | undefined): string | undefined {
  return cleanSetup(config.worktreeSetup) || (actionsTrusted(config, a) ? a?.setup : undefined)
}

export function effectiveSettle(config: ProjectConfig, a: ProjectActions | undefined): string | undefined {
  return actionsTrusted(config, a) ? a?.settle : undefined
}

export type SettleRun = { ran: false } | { ran: true; ok: boolean; worktree: string; message: string }

function withoutFinalSeparators(path: string): string {
  let end = path.length
  while (end > 0 && (path[end - 1] === '/' || path[end - 1] === '\\')) end -= 1
  return path.slice(0, end)
}

const inside = (dir: string, root: string): boolean => {
  const r = withoutFinalSeparators(root)
  return dir === r || dir.startsWith(`${r}/`) || dir.startsWith(`${r}\\`)
}

export function settleTree(trees: readonly { path: string; main?: boolean }[], cwd: string): string | undefined {
  if (!cwd) return undefined
  const linked = trees.filter((t) => !t.main && t.path && inside(cwd, t.path))
  return linked.toSorted((a, b) => b.path.length - a.path.length)[0]?.path
}
