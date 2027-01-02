/*
 * Reads the worktrees of every project for the Worktrees view and removes one only after checking it again.
 *
 * For each project it lists `git worktree list --porcelain`, then per tree, at most four at once, reads the state in
 * one `git status --porcelain=v2 --branch -z` (changes, upstream, ahead and behind), the last commit, the distance to
 * the project's main branch (`baseBranch` of the project, local or on origin) and whether HEAD is contained in it.
 * Terminal and ACP panes of the app are matched to the deepest tree that holds their start folder; panes on another
 * machine and panes whose program ended are not counted. Git always runs through the git service with arguments as an
 * array, so a branch or folder name is never read by a shell.
 *
 * Removal reads the list and the tree again, applies the shared rules of src/shared/worktree-board.ts with every
 * terminal or ACP pane and every open or running chat whose folder is inside the tree, and runs
 * `git worktree remove <path>` without --force on the path that git itself listed. It never deletes a branch and never
 * prunes other entries.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Project, TerminalInfo, Worktree } from '@shared/types'
import {
  parseTreeStatus,
  removalBlockers,
  treeOfFolder,
  type WorktreeBoard,
  type WorktreeChat,
  type WorktreePane,
  type WorktreeRow
} from '@shared/worktree-board'
import { git } from './git'
import { parseWorktrees } from './worktrees'

const LIMIT = 4

const real = (p: string): string => {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return path.resolve(p)
  }
}

const inside = (folder: string, tree: string): boolean => treeOfFolder([real(tree)], real(folder)) !== undefined

const livePanes = (panes: readonly TerminalInfo[]): TerminalInfo[] =>
  panes.filter((p) => p.status !== 'exited' && !p.machine && p.cwd)

const paneOf = (t: TerminalInfo): WorktreePane => ({ id: t.id, title: t.name || t.title, agent: t.agent, kind: t.kind })

export async function pool<T, R>(
  items: readonly T[],
  fn: (item: T, at: number) => Promise<R>,
  limit = LIMIT
): Promise<R[]> {
  const out: R[] = Array.from({ length: items.length })
  let next = 0
  const worker = async (): Promise<void> => {
    if (next >= items.length) return
    const i = next++
    out[i] = await fn(items[i], i)
    return worker()
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

export async function mainRef(project: Project): Promise<{ name: string; ref: string } | undefined> {
  const name = project.config.baseBranch || 'main'
  if (name.startsWith('-')) return undefined
  const refs = [`refs/heads/${name}`, `refs/remotes/origin/${name}`]
  const found = await Promise.all(
    refs.map((ref) =>
      git(project.path, ['rev-parse', '--verify', '--quiet', ref]).then(
        () => true,
        () => false
      )
    )
  )
  const at = found.indexOf(true)
  return at < 0 ? undefined : { name, ref: refs[at] }
}

async function readTree(
  project: Project,
  tree: Worktree,
  base: { name: string; ref: string } | undefined,
  panes: WorktreePane[]
): Promise<WorktreeRow> {
  const listed = tree.branch === '(odłączony HEAD)' ? '' : tree.branch
  const row: WorktreeRow = {
    projectId: project.id,
    projectName: project.name,
    path: tree.path,
    branch: listed,
    detached: !listed,
    main: tree.main,
    locked: Boolean(tree.locked),
    missing: !fs.existsSync(tree.path),
    head: tree.head,
    mainBranch: base?.name,
    changes: null,
    merged: false,
    pushed: false,
    panes
  }
  if (row.missing) return row
  const dir = tree.path
  const [status, last, distance, merged] = await Promise.all([
    git(dir, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=normal'])
      .then(parseTreeStatus)
      .catch(() => undefined),
    git(dir, ['log', '-1', '--format=%H%x1f%ct%x1f%s', 'HEAD']).catch(() => ''),
    base
      ? git(dir, ['rev-list', '--left-right', '--count', `${base.ref}...HEAD`]).catch(() => '')
      : Promise.resolve(''),
    base
      ? git(dir, ['merge-base', '--is-ancestor', 'HEAD', base.ref]).then(
          () => true,
          () => false
        )
      : Promise.resolve(false)
  ])
  if (status) {
    row.changes = status.changes
    row.branch = status.branch || listed
    row.detached = !status.branch
    row.upstream = status.upstream
    row.ahead = status.ahead
    row.behind = status.behind
    row.pushed = Boolean(status.upstream) && status.ahead === 0
  }
  const [hash, time, ...subject] = last.trim().split('\x1f')
  if (hash && time) row.commit = { hash, time: Number(time) * 1000, subject: subject.join('\x1f') }
  const m = /^(\d+)\s+(\d+)/.exec(distance.trim())
  if (m) {
    row.behindMain = Number(m[1])
    row.aheadMain = Number(m[2])
  }
  row.merged = merged
  return row
}

export const listTrees = async (project: Project): Promise<Worktree[]> =>
  parseWorktrees((await git(project.path, ['worktree', 'list', '--porcelain'])).trim())

export function uniqueTrees<T extends { tree: Worktree }>(all: readonly T[]): T[] {
  const seen = new Set<string>()
  return all.filter((x) => {
    const key = real(x.tree.path)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export async function worktreeBoard(
  projects: readonly Project[],
  terminals: readonly TerminalInfo[]
): Promise<WorktreeBoard> {
  const errors: WorktreeBoard['errors'] = []
  const listed = await Promise.all(
    projects.map(async (project) => {
      try {
        if (!fs.existsSync(project.path)) throw new Error('Folder projektu nie istnieje.')
        const [trees, base] = await Promise.all([listTrees(project), mainRef(project)])
        return { project, trees, base }
      } catch (error) {
        errors.push({ projectId: project.id, projectName: project.name, message: (error as Error).message })
        return { project, trees: [] as Worktree[], base: undefined }
      }
    })
  )
  const unique = uniqueTrees(listed.flatMap((l) => l.trees.map((tree) => ({ ...l, tree }))))
  const reals = unique.map((x) => real(x.tree.path))
  const owner = new Map<string, WorktreePane[]>()
  for (const t of livePanes(terminals)) {
    const tree = treeOfFolder(reals, real(t.cwd))
    if (!tree) continue
    const list = owner.get(tree)
    if (list) list.push(paneOf(t))
    else owner.set(tree, [paneOf(t)])
  }
  const rows = await pool(unique, (x) => readTree(x.project, x.tree, x.base, owner.get(real(x.tree.path)) || []))
  return { rows, errors, readAt: Date.now() }
}

export async function removeWorktreeChecked(
  project: Project,
  treePath: string,
  terminals: readonly TerminalInfo[],
  chats: readonly WorktreeChat[] = []
): Promise<void> {
  const target = (await listTrees(project)).find((w) => real(w.path) === real(treePath))
  if (!target) throw new Error('Tego drzewa nie ma już na liście git worktree.')
  const seen = new Set<string>()
  const panes: WorktreePane[] = []
  for (const t of livePanes(terminals)) {
    if (!inside(t.cwd, target.path) || seen.has(t.id)) continue
    seen.add(t.id)
    panes.push(paneOf(t))
  }
  for (const c of chats) {
    if (c.archived || !c.cwd || !inside(c.cwd, target.path) || seen.has(c.id)) continue
    seen.add(c.id)
    panes.push({ id: c.id, title: c.title || c.agent, agent: c.agent, kind: 'chat' })
  }
  const row = await readTree(project, target, await mainRef(project), panes)
  const blockers = removalBlockers(row)
  if (blockers.length) throw new Error(blockers.join(' · '))
  await git(project.path, ['worktree', 'remove', target.path])
}
