/*
 * Busy-folder detection and the pool of prepared worktrees.
 *
 * - taskBusy says whether the project's main folder is held by another task (its branch is checked out and it is in
 *   progress, or the folder has uncommitted changes), so a start can offer "Pracuj równolegle".
 * - acquireWorktree reuses the task's own worktree, else a free pool worktree (linked, under the app's worktrees
 *   folder, detached head, clean, no task points at it), else creates `pool-N`, and puts the task branch in it.
 * - releaseTaskWorktree sends a task's worktree back to the pool: it must be clean; the head is detached (the branch
 *   stays), and the task no longer points at it. Free worktrees are removed with `git worktree remove` without --force.
 * - prepareWorktree copies the project's local files (for example environment files; never over an existing file and
 *   never through a link) and runs the project's setup command in the worktree, again only when the hash of the
 *   lockfiles changed. The command is the person's own project setting and runs in the worktree folder with a
 *   15 minute limit; a failure is reported and never stops the start.
 * - A repository can also check in `.skribly/actions.json` with a setup and a settle command. They run only after the
 *   person trusted those exact commands in the project settings; settle runs in the worktree before it is released,
 *   and in the worktree of a session when the person marks that session as settled (settleSessionWorktree).
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { PoolInfo, Project, SetupResult, TaskBusy, Worktree } from '@shared/types'
import {
  DETACHED,
  LOCKFILES,
  busyBy,
  cleanCopyList,
  nextPoolName,
  pathKey,
  pickFreeWorktree
} from '@shared/worktree-pool'
import {
  ACTIONS_FILE,
  actionsKey,
  actionsTrusted,
  effectiveSettle,
  effectiveSetup,
  parseActions,
  settleTree
} from '@shared/project-actions'
import type { ProjectActions, SettleRun } from '@shared/project-actions'
import { emit } from '../bus'
import { eachSequential } from '../sequential'
import { run } from '../env'
import { readJson, writeJson } from '../store'
import { excludeLocally, git, status } from './git'
import { getProject } from './projects'
import { localTasks, readTaskMeta, slug, taskDir, writeTaskMeta } from './tasks'
import { worktreeList, worktreesRoot } from './worktrees'

const canon = (p: string): string => {
  try {
    return pathKey(fs.realpathSync(p))
  } catch {
    return pathKey(p)
  }
}

const SETUP_LIMIT_MS = 15 * 60_000
const STATE_FILE = 'worktree-pool'

type PoolState = Record<string, { lock: string }>

export async function taskBusy(projectId: string, key: string): Promise<TaskBusy> {
  const project = getProject(projectId)
  const st = await status(project.path)
  const dirty = st.files.some((f) => f.kind !== 'untracked')
  const tasks = localTasks(project.id).map((t) => ({ key: t.key, title: t.title, branch: t.branch, stage: t.stage }))
  const by = busyBy({ branch: st.branch, dirty, selfKey: key, tasks })
  return {
    busy: Boolean(by),
    branch: st.branch,
    dirty,
    ...(by ? { by: { key: by.key, title: by.title, branch: by.branch } } : {})
  }
}

async function isClean(dir: string): Promise<boolean> {
  try {
    return (await status(dir)).files.length === 0
  } catch {
    return false
  }
}

async function onABranch(dir: string): Promise<boolean> {
  try {
    const out = await git(dir, [
      'for-each-ref',
      '--contains',
      'HEAD',
      '--count=1',
      '--format=%(refname)',
      'refs/heads',
      'refs/remotes'
    ])
    return out.trim() !== ''
  } catch {
    return false
  }
}

const usedPaths = (projectId: string): Set<string> =>
  new Set(
    localTasks(projectId).flatMap((t) => {
      const wt = readTaskMeta(t.dir)?.worktree
      return wt ? [canon(wt)] : []
    })
  )

async function freeTrees(projectId: string): Promise<Worktree[]> {
  const root = canon(worktreesRoot())
  const trees = (await worktreeList(projectId)).filter((w) => !w.main && w.branch === DETACHED)
  const clean = new Set<string>()
  await eachSequential(trees, async (w) => {
    if ((await isClean(w.path)) && (await onABranch(w.path))) clean.add(canon(w.path))
  })
  const used = usedPaths(projectId)
  return trees.filter((w) => pickFreeWorktree([{ ...w, path: canon(w.path) }], { root, used, clean }))
}

export function readActions(project: Project): ProjectActions | undefined {
  try {
    return parseActions(fs.readFileSync(path.join(project.path, ACTIONS_FILE), 'utf8'))
  } catch {
    return undefined
  }
}

export async function worktreePool(projectId: string): Promise<PoolInfo> {
  const project = getProject(projectId)
  const all = (await worktreeList(projectId)).filter((w) => !w.main)
  const free = await freeTrees(projectId)
  const actions = readActions(project)
  return {
    free: free.length,
    used: all.length - free.length,
    ...(actions
      ? { actions: { ...actions, key: actionsKey(actions), trusted: actionsTrusted(project.config, actions) } }
      : {})
  }
}

export async function worktreePoolClean(projectId: string): Promise<PoolInfo & { removed: number }> {
  const project = getProject(projectId)
  let removed = 0
  await eachSequential(await freeTrees(projectId), async (w) => {
    try {
      await git(project.path, ['worktree', 'remove', w.path])
      removed++
    } catch {}
  })
  await git(project.path, ['worktree', 'prune']).catch(() => undefined)
  return { ...(await worktreePool(projectId)), removed }
}

export async function releaseTaskWorktree(
  projectId: string,
  key: string
): Promise<{ released: boolean; reason?: string }> {
  const project = getProject(projectId)
  const dir = taskDir(project.path, key)
  const wt = readTaskMeta(dir)?.worktree
  if (!wt) return { released: false, reason: 'To zadanie nie ma własnego worktree.' }
  const listed = (await worktreeList(projectId)).find((w) => !w.main && canon(w.path) === canon(wt))
  if (!listed) return { released: false, reason: 'Git nie zna już tego worktree.' }
  const settle = effectiveSettle(project.config, readActions(project))
  if (settle) {
    const [file, args] = shellOf(settle)
    await run(file, args, { cwd: listed.path, timeout: SETUP_LIMIT_MS }).catch(() => undefined)
  }
  if (!(await isClean(listed.path)))
    return { released: false, reason: 'Worktree ma niezapisane zmiany: zatwierdź je albo odrzuć, potem zwolnij.' }
  await git(listed.path, ['switch', '--detach'])
  writeTaskMeta(dir, { worktree: undefined })
  return { released: true }
}

export async function settleSessionWorktree(projectId: string | undefined, cwd: string): Promise<SettleRun> {
  if (!projectId) return { ran: false }
  const project = getProject(projectId)
  const settle = effectiveSettle(project.config, readActions(project))
  if (!settle) return { ran: false }
  const trees = (await worktreeList(projectId)).map((w) => ({ path: canon(w.path), main: w.main }))
  const worktree = settleTree(trees, canon(cwd))
  if (!worktree) return { ran: false }
  const [file, args] = shellOf(settle)
  const result = await run(file, args, { cwd: worktree, timeout: SETUP_LIMIT_MS })
  const ok = result.code === 0
  const message = ok ? '' : (result.stderr || result.stdout).trim().split('\n').slice(-3).join(' ').slice(0, 300)
  return { ran: true, ok, worktree, message }
}

async function sweepDone(projectId: string): Promise<void> {
  const done = localTasks(projectId).filter((t) => t.stage === 'gotowe' && readTaskMeta(t.dir)?.worktree)
  await eachSequential(done, async (t) => {
    await releaseTaskWorktree(projectId, t.key).catch(() => undefined)
  })
}

export async function acquireWorktree(opts: { projectId: string; branch: string; base?: string }): Promise<Worktree> {
  const project = getProject(opts.projectId)
  const branch = opts.branch.trim()
  if (!branch || /\s|\.\.|^-/.test(branch)) throw new Error('Nieprawidłowa nazwa gałęzi.')
  const own = (await worktreeList(project.id)).find((w) => w.branch === branch && !w.main)
  if (own) return own
  await sweepDone(project.id)
  const free = (await freeTrees(project.id))[0]
  let dir = free?.path
  const from = opts.base || 'HEAD'
  if (!dir) {
    const all = await worktreeList(project.id)
    const parent = path.join(worktreesRoot(), slug(path.basename(project.path)) || 'repo')
    dir = path.join(parent, nextPoolName(all.map((w) => w.path)))
    fs.mkdirSync(parent, { recursive: true })
    await git(project.path, ['worktree', 'add', '--detach', dir, from])
    await excludeLocally(dir, '.skribly/').catch(() => undefined)
  }
  const local = (await git(project.path, ['branch', '--list', branch])).trim()
  await git(dir, local ? ['switch', branch] : ['switch', '-c', branch, from])
  const found = (await worktreeList(project.id)).find((w) => canon(w.path) === canon(dir))
  return found || { path: dir, branch, head: '', main: false }
}

const lockHash = (dir: string): string => {
  const hash = createHash('sha256')
  let any = false
  for (const name of LOCKFILES) {
    try {
      hash.update(`${name}\0`).update(fs.readFileSync(path.join(dir, name)))
      any = true
    } catch {}
  }
  return any ? hash.digest('hex') : ''
}

function copyLocalFiles(project: Project, dir: string): number {
  let copied = 0
  const root = fs.realpathSync(dir)
  for (const rel of cleanCopyList(project.config.worktreeCopy)) {
    try {
      const from = path.join(project.path, rel)
      const to = path.join(dir, rel)
      if (!fs.lstatSync(from).isFile() || fs.existsSync(to)) continue
      fs.mkdirSync(path.dirname(to), { recursive: true })
      const parent = fs.realpathSync(path.dirname(to))
      if (parent !== root && !parent.startsWith(root + path.sep)) continue
      fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL)
      copied++
    } catch {}
  }
  return copied
}

const shellOf = (command: string): [string, string[]] =>
  process.platform === 'win32'
    ? ['cmd.exe', ['/d', '/s', '/c', command]]
    : [process.env.SHELL || '/bin/sh', ['-c', command]]

export async function prepareWorktree(project: Project, dir: string, wait: boolean): Promise<SetupResult> {
  copyLocalFiles(project, dir)
  const command = effectiveSetup(project.config, readActions(project))
  if (!command) return 'none'
  const lock = lockHash(dir)
  const state = readJson<PoolState>(STATE_FILE, {})
  const known = state[pathKey(dir)]
  if (known && known.lock === lock) return 'unchanged'
  const job = (async (): Promise<SetupResult> => {
    const [file, args] = shellOf(command)
    const result = await run(file, args, { cwd: dir, timeout: SETUP_LIMIT_MS })
    if (result.code === 0) {
      writeJson(STATE_FILE, { ...readJson<PoolState>(STATE_FILE, {}), [pathKey(dir)]: { lock } })
      return 'ran'
    }
    return `failed: ${(result.stderr || result.stdout).trim().split('\n').slice(-3).join(' ').slice(0, 300)}`
  })()
  if (wait) return job
  void job.then((r) => {
    emit('worktree:setup', {
      path: dir,
      ok: r === 'ran',
      message: r === 'ran' ? '' : r.replace(/^failed: /, '')
    })
    return undefined
  })
  return 'running'
}
