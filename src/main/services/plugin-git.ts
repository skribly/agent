/*
 * The git history of a plugin's folder (.docs/adr/0005-extension-runtime-and-review.md): every enabled state is a
 * commit, so a change can be shown against the last enabled state and rolled back. The repository belongs to the app,
 * not to the plugin: it lives in `plugin-repos/<name>.git` of the app's data folder and every command names it with
 * `--git-dir` and the plugin folder with `--work-tree`. A plugin folder that holds a `.git` entry anywhere, in any
 * spelling, is refused before git runs, because a planted git config or attributes file could make git start a program
 * of the plugin outside the sandbox (fsmonitor, an external diff, a textconv or filter driver, a pager, an ssh
 * command). Every call also turns those off with `-c` settings, reads no system or global config and no system
 * attributes and inherits no GIT_* variable. The global config, the attributes and excludes files and the hooks folder
 * are paths the app owns in the repositories folder (emptyGitPaths): an empty file `.empty` and an empty folder
 * `.empty-hooks`, checked before every call (a link, a folder or content is removed and made empty again), never a null
 * device: Git for Windows refuses the `\\.\nul` of os.devNull and reads `/dev/null` as a real path on the current
 * drive, where anyone could plant `C:\dev\null\pre-commit`. The repository's own `info/attributes`, which wins over any
 * `.gitattributes`, unsets filters, merge drivers and text conversion for every path and sets the plain text diff, so
 * no diff driver is named and the review still shows lines. Staging takes every file of the folder, ignored ones
 * included, so a `.gitignore` cannot hide code from the review. The review writes the folder as one tree object and
 * diffs that tree against the local tag `skribly-enabled` (or the empty tree), so the review names exactly the state it
 * shows by its tree id. Enabling commits a tree that was checked (commitTree) and moves the tag to it; extract writes a
 * tree into a fresh temporary folder, so the manifest and the digest are read from that object and not from the live
 * folder. A roll back first commits what is there, so nothing is lost, then restores the chosen commit as a new commit.
 * The git commands of one repository run one after another, so a build's step commit and a review never meet on
 * the index lock. Only local git commands run, through the runner handed in (run() of env.ts in the app: an argument list, no shell),
 * with a fixed author. The tests of a plugin run only on the person's request, with a time limit, because they are the
 * plugin's code outside the plugin window: they go through the OS sandbox runner handed in (runSandboxed of
 * resources/hooks/plugin-sandbox.mjs in the app) with the sandbox the person was shown as a promise; when that sandbox
 * is gone at the moment of the run, the run is refused rather than started without it, and the result names the
 * protection it ran under. wishes reads back, oldest first, the wish of every build and change of the plugin from the
 * `BRIEF.md` of its "wish" and "change wish" commits (at most WISH_LIMIT, the latest), so a profile keeps the prompt
 * the plugin was built from.
 */
import fs from 'node:fs'
import { writeFresh } from './task-files'
import os from 'node:os'
import path from 'node:path'
import { foldPart } from '@shared/plugin-api'
import { BRIEF_FILE } from '@shared/extension-build'
import { wishFromBrief } from '@shared/plugin-profiles'
import type { BrokerRun } from '../plugin-host/broker'
import type { SandboxInfo } from '@shared/extension-plugins'
import { chooseSandbox, detectSandbox, runSandboxed } from '../../../resources/hooks/plugin-sandbox.mjs'

export type CodeRun = (options: {
  folder: string
  program: string
  args: string[]
  timeoutMs: number
  promised: SandboxInfo
}) => Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean; sandbox: SandboxInfo }>

let detected: SandboxInfo | undefined

const infoOf = (found: { kind: SandboxInfo['kind']; reason?: SandboxInfo['reason'] }): SandboxInfo =>
  found.kind === 'none' ? { kind: 'none', reason: found.reason } : { kind: found.kind }

export const pluginSandbox = (): SandboxInfo => {
  detected ??= infoOf(detectSandbox())
  return detected
}

export function createSandboxedRun(detect: typeof detectSandbox = detectSandbox): CodeRun {
  return async ({ promised, ...options }) => {
    const chosen = chooseSandbox(promised, detect())
    if (!chosen.sandbox)
      return { code: 126, stdout: '', stderr: chosen.refuse ?? '', timedOut: false, sandbox: promised }
    const result = await runSandboxed({ ...options, sandbox: chosen.sandbox })
    return { ...result, sandbox: infoOf(result.sandbox) }
  }
}

export const sandboxedRun: CodeRun = createSandboxedRun()

export const ENABLED_TAG = 'skribly-enabled'
export const DIFF_LIMIT = 512 * 1024
export const TEST_TIMEOUT_MS = 120_000
export const HISTORY_LIMIT = 50
export const WISH_LIMIT = 20
export const EMPTY_FILE = '.empty'
export const EMPTY_HOOKS = '.empty-hooks'
export const REPO_ATTRIBUTES = '* -filter diff -merge -text -ident -working-tree-encoding\n'
export const REPO_EXCLUDE = '.git\n'
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

export interface EmptyGitPaths {
  file: string
  hooks: string
}

const lstat = (file: string): fs.Stats | undefined => {
  try {
    return fs.lstatSync(file)
  } catch {
    return undefined
  }
}

const emptyFolder = (dir: string): boolean => Boolean(lstat(dir)?.isDirectory()) && fs.readdirSync(dir).length === 0

const emptyFile = (file: string): boolean => {
  const stat = lstat(file)
  return Boolean(stat?.isFile()) && stat?.size === 0
}

export function emptyGitPaths(repos: string): EmptyGitPaths {
  fs.mkdirSync(repos, { recursive: true, mode: 0o700 })
  const hooks = path.join(repos, EMPTY_HOOKS)
  const file = path.join(repos, EMPTY_FILE)
  if (!emptyFolder(hooks)) {
    fs.rmSync(hooks, { recursive: true, force: true })
    fs.mkdirSync(hooks, { mode: 0o700 })
  }
  if (!emptyFile(file)) {
    fs.rmSync(file, { recursive: true, force: true })
    fs.writeFileSync(file, '', { mode: 0o600, flag: 'wx' })
  }
  if (!emptyFolder(hooks) || !emptyFile(file)) throw new Error('Nie udało się przygotować pustych ścieżek dla gita.')
  return { file, hooks }
}

const SETTINGS = [
  'user.name=Skribly Agent',
  'user.email=agent@skribly.invalid',
  'commit.gpgSign=false',
  'tag.gpgSign=false',
  'core.fsmonitor=false',
  'core.untrackedCache=false',
  'diff.external=',
  'core.pager=cat',
  'core.sshCommand=false',
  'core.editor=false',
  'core.symlinks=false',
  'core.autocrlf=false',
  'credential.helper=',
  'protocol.allow=never',
  'diff.ignoreSubmodules=all',
  'submodule.recurse=false',
  'status.submoduleSummary=false',
  'gc.auto=0',
  'maintenance.auto=false',
  'init.defaultBranch=main'
]

export const gitSettings = (empty: EmptyGitPaths): string[] =>
  [
    ...SETTINGS,
    `core.attributesFile=${empty.file}`,
    `core.excludesFile=${empty.file}`,
    `core.hooksPath=${empty.hooks}`
  ].flatMap((setting) => ['-c', setting])
const ADD_PATHS = ['.', ':(exclude,icase).git', ':(exclude,glob,icase)**/.git/**']
const SHA = /^[0-9a-f]{7,40}$/
export const TREE_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const NAME = /^[a-z0-9][a-z0-9-]*$/

export interface PluginCommit {
  sha: string
  date: string
  subject: string
  enabled: boolean
}

export interface PluginTestRun {
  command: string
  code: number
  output: string
  sandbox: SandboxInfo
  timedOut?: boolean
}

export function gitEntryIn(folder: string): string | undefined {
  const queue = ['']
  while (queue.length) {
    const rel = queue.shift() ?? ''
    let entries: fs.Dirent[] = []
    try {
      entries = fs.readdirSync(path.join(folder, rel), { withFileTypes: true })
    } catch {
      entries = []
    }
    for (const entry of entries) {
      const at = rel ? `${rel}/${entry.name}` : entry.name
      if (foldPart(entry.name) === '.git') return at
      if (entry.isDirectory()) queue.push(at)
    }
  }
  return undefined
}

export function gitEnv(empty: EmptyGitPaths): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {}
  for (const key of Object.keys(process.env)) if (/^GIT_/i.test(key)) env[key] = undefined
  return {
    ...env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: empty.file,
    GIT_ATTR_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0'
  }
}

function refuseOwnGit(folder: string): void {
  if (gitEntryIn(folder) !== undefined)
    throw new Error(
      'W folderze wtyczki jest repozytorium git (wpis .git). Skribly sam prowadzi historię wtyczki, więc usuń ten wpis i spróbuj ponownie.'
    )
}

export function createPluginGit(run: BrokerRun, repos: string, timeoutMs = 30_000, codeRun: CodeRun = sandboxedRun) {
  const repoOf = (folder: string): string => {
    const name = path.basename(folder)
    if (!NAME.test(name)) throw new Error('Nie ma takiej wtyczki w folderze rozszerzeń.')
    return path.join(repos, `${name}.git`)
  }

  const queues = new Map<string, Promise<unknown>>()

  const gitIn = (
    folder: string,
    workTree: string,
    args: string[],
    allowFail = false,
    extra: Record<string, string> = {}
  ) => {
    const repo = repoOf(folder)
    const step = async () => {
      refuseOwnGit(folder)
      const empty = emptyGitPaths(repos)
      const result = await run(
        'git',
        [...gitSettings(empty), `--git-dir=${repo}`, `--work-tree=${workTree}`, ...args],
        {
          cwd: workTree,
          timeoutMs,
          env: { ...gitEnv(empty), ...extra }
        }
      )
      if (result.code !== 0 && !allowFail) throw new Error(`git ${args[0]}: ${(result.stderr || result.stdout).trim()}`)
      return result
    }
    const next = (queues.get(repo) ?? Promise.resolve()).then(step, step)
    const tail = next.catch(() => undefined)
    queues.set(repo, tail)
    void tail.finally(() => {
      if (queues.get(repo) === tail) queues.delete(repo)
    })
    return next
  }

  const git = (folder: string, args: string[], allowFail = false) => gitIn(folder, folder, args, allowFail)

  const hasRepo = (folder: string): boolean => fs.existsSync(path.join(repoOf(folder), 'HEAD'))

  const ensureRepo = async (folder: string): Promise<void> => {
    refuseOwnGit(folder)
    const repo = repoOf(folder)
    if (!hasRepo(folder)) {
      fs.mkdirSync(repos, { recursive: true })
      await git(folder, ['init', '-q', '--template='])
    }
    fs.mkdirSync(path.join(repo, 'info'), { recursive: true })
    writeFresh(path.join(repo, 'info', 'attributes'), REPO_ATTRIBUTES)
    writeFresh(path.join(repo, 'info', 'exclude'), REPO_EXCLUDE)
  }

  const stage = async (folder: string): Promise<string> => {
    await ensureRepo(folder)
    await git(folder, ['add', '-A', '-f', '--', ...ADD_PATHS])
    return (await git(folder, ['write-tree'])).stdout.trim()
  }

  const commitAll = async (folder: string, message: string): Promise<string> => {
    await stage(folder)
    await git(folder, ['commit', '-q', '--allow-empty', '--no-verify', '-m', message])
    return (await git(folder, ['rev-parse', 'HEAD'])).stdout.trim()
  }

  const commitTree = async (folder: string, tree: string, message: string): Promise<string> => {
    if (!TREE_ID.test(tree)) throw new Error('To nie jest identyfikator żadnej zmiany.')
    const head = await git(folder, ['rev-parse', '-q', '--verify', 'HEAD^{commit}'], true)
    const parent = head.code === 0 ? ['-p', head.stdout.trim()] : []
    const sha = (await git(folder, ['commit-tree', tree, ...parent, '-m', message])).stdout.trim()
    await git(folder, ['update-ref', 'HEAD', sha])
    return sha
  }

  const enabledSha = async (folder: string): Promise<string | undefined> => {
    if (!hasRepo(folder)) return undefined
    const result = await git(folder, ['rev-parse', '-q', '--verify', `refs/tags/${ENABLED_TAG}`], true)
    return result.code === 0 ? result.stdout.trim() : undefined
  }

  return {
    repoOf,
    ensureRepo,
    stage,
    commitTree,
    enabledSha,

    async commitChanges(folder: string, message: string): Promise<string | undefined> {
      const tree = await stage(folder)
      const head = await git(folder, ['rev-parse', '-q', '--verify', 'HEAD^{tree}'], true)
      if (head.code === 0 && head.stdout.trim() === tree) return undefined
      return commitTree(folder, tree, message)
    },

    async markEnabled(folder: string, tree: string, version: string): Promise<string> {
      const sha = await commitTree(folder, tree, `enable ${version}`)
      await git(folder, ['tag', '-f', ENABLED_TAG, sha])
      return sha
    },

    async diff(folder: string): Promise<{ base?: string; tree: string; text: string; cut: boolean }> {
      const tree = await stage(folder)
      const base = await enabledSha(folder)
      const flags = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all']
      const result = await git(folder, [...flags, base ?? EMPTY_TREE, tree], true)
      const text = result.stdout
      return { base, tree, text: text.slice(0, DIFF_LIMIT), cut: text.length > DIFF_LIMIT }
    },

    async extract<T>(folder: string, tree: string, use: (base: string) => T): Promise<T> {
      if (!TREE_ID.test(tree)) throw new Error('To nie jest identyfikator żadnej zmiany.')
      const listed = await git(folder, ['ls-tree', '-r', '-z', '--full-tree', tree])
      const modes = listed.stdout
        .split('\0')
        .filter(Boolean)
        .map((line) => line.split(' ')[0])
      if (modes.some((mode) => mode !== '100644' && mode !== '100755'))
        throw new Error('Folderu tej wtyczki nie da się sprawdzić (dowiązanie, za dużo plików albo za duży).')
      const base = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-plugin-'))
      try {
        const copy = path.join(base, path.basename(folder))
        fs.mkdirSync(copy)
        const index = { GIT_INDEX_FILE: path.join(base, 'index') }
        await gitIn(folder, copy, ['read-tree', tree], false, index)
        await gitIn(folder, copy, ['checkout-index', '-a', '-f'], false, index)
        return use(base)
      } finally {
        fs.rmSync(base, { recursive: true, force: true })
      }
    },

    async history(folder: string): Promise<PluginCommit[]> {
      if (!hasRepo(folder)) return []
      const enabled = await enabledSha(folder)
      const result = await git(
        folder,
        ['log', `-${HISTORY_LIMIT}`, '--no-color', '--no-show-signature', '--format=%H%x1f%cI%x1f%s'],
        true
      )
      if (result.code !== 0) return []
      return result.stdout
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [sha = '', date = '', subject = ''] = line.split('\u001f')
          return { sha, date, subject, enabled: sha === enabled }
        })
    },

    async wishes(folder: string): Promise<string[]> {
      if (!hasRepo(folder)) return []
      const result = await git(
        folder,
        ['log', '--no-color', '--no-show-signature', '--format=%H%x1f%s', '--', BRIEF_FILE],
        true
      )
      if (result.code !== 0) return []
      const shas = result.stdout
        .split('\n')
        .map((line) => line.split('\u001f'))
        .filter(([sha = '', subject = '']) => SHA.test(sha) && /^(?:change )?wish: /.test(subject))
        .map(([sha = '']) => sha)
        .slice(0, WISH_LIMIT)
        .toReversed()
      const briefs = await Promise.all(
        shas.map((sha) => git(folder, ['cat-file', 'blob', `${sha}:${BRIEF_FILE}`], true))
      )
      return briefs.flatMap((brief) => {
        const wish = brief.code === 0 ? wishFromBrief(brief.stdout) : undefined
        return wish ? [wish] : []
      })
    },

    async rollback(folder: string, sha: string): Promise<string> {
      if (!SHA.test(sha)) throw new Error('To nie jest identyfikator żadnej zmiany.')
      await commitAll(folder, 'before roll back')
      const known = await git(folder, ['cat-file', '-e', `${sha}^{commit}`], true)
      if (known.code !== 0) throw new Error('Tej zmiany nie ma w historii wtyczki, więc nie można do niej wrócić.')
      await git(folder, ['restore', `--source=${sha}`, '--staged', '--worktree', '--', '.'])
      return commitAll(folder, `roll back to ${sha.slice(0, 12)}`)
    },

    async test(folder: string, shown?: SandboxInfo): Promise<PluginTestRun> {
      let npm = false
      try {
        const pkg = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) as {
          scripts?: Record<string, unknown>
        }
        npm = typeof pkg.scripts?.test === 'string'
      } catch {
        npm = false
      }
      const [program, args] = npm ? ['npm', ['test']] : ['node', ['--test']]
      const promised = shown && shown.kind !== 'none' ? shown : pluginSandbox()
      const result = await codeRun({ folder, program, args, timeoutMs: TEST_TIMEOUT_MS, promised })
      return {
        command: `${program} ${args.join(' ')}`,
        code: result.code,
        output: `${result.stdout}${result.stderr}`.slice(-DIFF_LIMIT),
        sandbox: result.sandbox,
        ...(result.timedOut ? { timedOut: true } : {})
      }
    }
  }
}

export type PluginGit = ReturnType<typeof createPluginGit>
