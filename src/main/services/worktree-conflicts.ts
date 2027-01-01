/*
 * Finds the worktrees of a project whose changes will conflict when they are merged, for the Worktrees view.
 *
 * For every tree it lists the files that differ from the point where the tree left the project's main branch, with
 * the changes that are not committed yet, because an agent usually commits only at the end. Trees that changed a file
 * of the same name are merged on trial with `git merge-tree --write-tree` (git 2.38 or newer), which touches no
 * branch, no index and no working folder. Changes without a commit take part through a commit made only for the trial
 * from a copy of the index. The copy keeps the time of the index, by which git notices a file saved in the same second.
 * New objects go to a temporary folder that is removed at the end, so nothing is left in the repository.
 *
 * A pair that git cannot compare is left out, and so is a tree or a project it cannot read: `failed` says that there was
 * one, so nobody is told that nothing will conflict. Each project gets at most MAX_PAIRS trials; the number of pairs over
 * that is reported. It runs when the view asks, never on a timer.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Project, Worktree } from '@shared/types'
import type { WorktreeConflict, WorktreeConflicts } from '@shared/worktree-board'
import { run, type RunResult } from '../env'
import { git } from './git'
import { listTrees, mainRef, pool, uniqueTrees } from './worktree-board'

const probe = (...a: unknown[]): void => fs.appendFileSync(path.join(os.tmpdir(), 'probe.txt'), a.map((x) => (x instanceof Error ? x.stack : JSON.stringify(x))).join(' ') + '\n')
const MAX_PAIRS = 60
const USAGE_ERROR = 129
const AUTHOR = {
  GIT_AUTHOR_NAME: 'Skribly',
  GIT_AUTHOR_EMAIL: 'trial@localhost',
  GIT_COMMITTER_NAME: 'Skribly',
  GIT_COMMITTER_EMAIL: 'trial@localhost'
}

interface Changed {
  tree: Worktree
  files: Set<string>
  untracked: Set<string>
  dirty: boolean
}

type Pair = readonly [Changed, Changed, string[]]

const list = (text: string): string[] => text.split('\0').filter(Boolean)

async function changesOf(tree: Worktree, base: string): Promise<Changed | undefined> {
  try {
    const from = (await git(tree.path, ['merge-base', base, 'HEAD'])).trim()
    const [own, open, fresh] = await Promise.all([
      git(tree.path, ['diff', '--name-only', '--no-renames', '-z', from]),
      git(tree.path, ['diff', '--name-only', '--no-renames', '-z', 'HEAD']),
      git(tree.path, ['ls-files', '--others', '--exclude-standard', '-z'])
    ])
    const untracked = new Set(list(fresh))
    return { tree, files: new Set([...list(own), ...untracked]), untracked, dirty: open !== '' }
  } catch (e) {
    probe('PROBE changes', e)
    return undefined
  }
}

function pairsOf(trees: Changed[]): Pair[] {
  return trees.flatMap((a, i) =>
    trees.slice(i + 1).flatMap((b): Pair[] => {
      const shared = [...a.files].filter((file) => b.files.has(file))
      return shared.length ? [[a, b, shared]] : []
    })
  )
}

async function gitWith(env: Record<string, string>, cwd: string, args: string[], input?: string): Promise<RunResult> {
  return run('git', ['-c', 'core.quotepath=off', '-c', 'core.fsmonitor=false', ...args], {
    cwd,
    env: { ...env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' },
    timeout: 60_000,
    ...(input === undefined ? {} : { input })
  })
}

async function commitForTrial(
  changed: Changed,
  shared: Set<string>,
  temp: string,
  name: string,
  env: Record<string, string>
): Promise<string> {
  const { tree, dirty, untracked } = changed
  const fresh = [...untracked].filter((file) => shared.has(file))
  if (!dirty && !fresh.length) return tree.head
  const own = path.resolve(tree.path, (await git(tree.path, ['rev-parse', '--git-path', 'index'])).trim())
  const index = path.join(temp, name)
  const { atime, mtime } = fs.statSync(own)
  fs.copyFileSync(own, index)
  fs.utimesSync(index, atime, mtime)
  const withIndex = { ...env, ...AUTHOR, GIT_INDEX_FILE: index }
  const done = async (args: string[], input?: string): Promise<string> => {
    const result = await gitWith(withIndex, tree.path, args, input)
    if (result.code !== 0) throw new Error(result.stderr.trim() || `git ${args[0]}`)
    return result.stdout.trim()
  }
  await done(['add', '--update'])
  if (fresh.length)
    await done(
      ['--literal-pathspecs', 'add', '--pathspec-from-file=-', '--pathspec-file-nul'],
      fresh.map((file) => `${file}\0`).join('')
    )
  return done(['commit-tree', await done(['write-tree']), '-p', tree.head, '-m', 'trial'])
}

async function conflictsOf(project: Project, trees: Worktree[]): Promise<WorktreeConflicts> {
  const none = { pairs: [], skipped: 0, oldGit: false, failed: false }
  if (trees.length < 2) return none
  const base = (await mainRef(project))?.ref ?? trees[0].head
  const present = trees.filter((tree) => fs.existsSync(tree.path))
  const changed = (await pool(present, (tree) => changesOf(tree, base))).filter((one) => one !== undefined)
  const unread = changed.length < present.length
  const all = pairsOf(changed)
  const pairs = all.slice(0, MAX_PAIRS)
  if (!pairs.length) return { ...none, failed: unread }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-trial-'))
  try {
    const objects = path.resolve(project.path, (await git(project.path, ['rev-parse', '--git-path', 'objects'])).trim())
    fs.mkdirSync(path.join(temp, 'objects'))
    const env = {
      GIT_OBJECT_DIRECTORY: path.join(temp, 'objects'),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(objects)
    }
    const taking = [...new Set(pairs.flatMap(([a, b]) => [a, b]))]
    const commits = new Map(
      await pool(taking, async (one, at): Promise<[Changed, string]> => {
        const shared = new Set(pairs.flatMap(([a, b, files]) => (a === one || b === one ? files : [])))
        return [one, await commitForTrial(one, shared, temp, `index-${at}`, env).catch((e) => (probe('PROBE commit', e), ''))]
      })
    )
    const results = await pool(pairs, async ([a, b]) => {
      const [first, second] = [commits.get(a), commits.get(b)]
      if (!first || !second) return undefined
      const args = ['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', first, second]
      const { code, stdout, stderr } = await gitWith(env, project.path, args)
      probe('PROBE merge', code, JSON.stringify(stdout), stderr, env)
      const conflict: WorktreeConflict = {
        projectId: project.id,
        paths: [a.tree.path, b.tree.path],
        files: [...new Set(list(stdout).slice(1))]
      }
      return { code, conflict }
    })
    return {
      pairs: results.flatMap((one) => (one?.code === 1 && one.conflict.files.length ? [one.conflict] : [])),
      skipped: all.length - pairs.length,
      oldGit: results.some((one) => one?.code === USAGE_ERROR),
      failed: unread || results.some((one) => !one || ![0, 1, USAGE_ERROR].includes(one.code))
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}

export async function worktreeConflicts(projects: readonly Project[]): Promise<WorktreeConflicts> {
  const listed = await Promise.all(
    projects.map(async (project) => ({ project, trees: await listTrees(project).catch((): Worktree[] => []) }))
  )
  const own = uniqueTrees(listed.flatMap(({ project, trees }) => trees.map((tree) => ({ project, tree }))))
  const found = await pool(
    projects,
    async (project) => {
      const trees = own.filter((one) => one.project === project && /[1-9a-f]/.test(one.tree.head))
      return conflictsOf(
        project,
        trees.map((one) => one.tree)
      ).catch((e) => (probe('PROBE project', e), { pairs: [], skipped: 0, oldGit: false, failed: true }))
    },
    1
  )
  return {
    pairs: found.flatMap((one) => one.pairs),
    skipped: found.reduce((sum, one) => sum + one.skipped, 0),
    oldGit: found.some((one) => one.oldGit),
    failed: found.some((one) => one.failed)
  }
}
