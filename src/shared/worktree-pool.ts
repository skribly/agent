/*
 * The pure rules of busy-folder detection and the pool of prepared worktrees.
 *
 * - The main folder is busy for a task when it has another task's branch checked out and that task is still in
 *   progress or the folder holds uncommitted changes.
 * - A worktree is free (back in the pool) when git lists it as a linked tree under the worktrees folder of the app, its
 *   head is detached (no branch), it is clean and no task points at it.
 * - Files to copy into a new worktree are plain relative paths (no `..`, no absolute path, no wildcard); the setup
 *   command is one line. The lockfile names say when the setup must run again: it reruns only when their content hash
 *   changes.
 * Nothing here touches the disk, so it imports nothing from Node.
 */
import type { Worktree } from './types'

export const DETACHED = '(odłączony HEAD)'
export const MAX_COPY_FILES = 20
export const MAX_SETUP_LENGTH = 300

export const LOCKFILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'Cargo.lock',
  'poetry.lock',
  'uv.lock',
  'Pipfile.lock',
  'Gemfile.lock',
  'composer.lock',
  'go.sum'
]

export interface BusyTask {
  key: string
  title: string
  branch?: string
  stage: string
}

export function busyBy(args: {
  branch: string
  dirty: boolean
  selfKey: string
  tasks: readonly BusyTask[]
}): BusyTask | undefined {
  if (!args.branch) return undefined
  return args.tasks.find(
    (t) => t.key !== args.selfKey && t.branch === args.branch && (t.stage !== 'gotowe' || args.dirty)
  )
}

export function validCopyPath(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const rel = value.trim()
  return (
    rel.length > 0 &&
    rel.length <= 200 &&
    !/^([/\\]|[a-zA-Z]:)/.test(rel) &&
    !/[*?<>|"\0]/.test(rel) &&
    !rel.split(/[/\\]/).some((part) => part === '..' || part === '' || part === '.')
  )
}

export function cleanCopyList(input: unknown): string[] {
  const list = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[\n,]/) : []
  const seen = new Set<string>()
  for (const item of list) {
    if (!validCopyPath(item)) continue
    seen.add(item.trim().replace(/\\/g, '/'))
    if (seen.size >= MAX_COPY_FILES) break
  }
  return [...seen]
}

export function cleanSetup(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined
  const line = input.trim()
  return line && line.length <= MAX_SETUP_LENGTH && !/[\r\n\0]/.test(line) ? line : undefined
}

const norm = (p: string): string => {
  const value = p.replace(/\\/g, '/')
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end -= 1
  return value.slice(0, end)
}

export const isInside = (root: string, p: string): boolean => {
  const base = norm(root)
  return base !== '' && norm(p).startsWith(`${base}/`)
}

export function pickFreeWorktree(
  trees: readonly Worktree[],
  opts: { root: string; used: ReadonlySet<string>; clean: ReadonlySet<string> }
): Worktree | undefined {
  return trees.find(
    (w) =>
      !w.main &&
      !w.locked &&
      w.branch === DETACHED &&
      isInside(opts.root, w.path) &&
      opts.clean.has(norm(w.path)) &&
      !opts.used.has(norm(w.path))
  )
}

export function nextPoolName(taken: readonly string[]): string {
  const names = new Set(taken.map((p) => norm(p).split('/').pop()))
  for (let i = 1; i < 1000; i++) if (!names.has(`pool-${i}`)) return `pool-${i}`
  return `pool-${Date.now()}`
}

export const pathKey = norm
