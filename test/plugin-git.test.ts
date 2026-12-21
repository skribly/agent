/*
 * Tests that git never runs a program a plugin brought along (src/main/services/plugin-git.ts). The malicious fixtures
 * hold a `.git/config` whose fsmonitor, filter, diff and pager settings point at a script that writes a marker file,
 * a `.gitattributes` that asks for those drivers, a nested `.git` and a parent environment that carries hostile GIT_*
 * variables and a global config. A control run of plain git first shows each fixture does start the script; then
 * the plugin's history refuses a folder with a `.git` entry before git runs, keeps its repository in the app's folder,
 * ignores the inherited environment and the planted attributes (also when it writes a reviewed tree into a temporary
 * copy), and the marker never appears. Discovery lists the `.git` entry as a problem, so such a plugin cannot be
 * enabled. Hooks, the global config and the attributes and excludes files are an empty folder and an empty file the
 * app owns next to the repositories, never a null device: hooks planted there or in the repository's own hooks folder
 * never run (a control run shows plain git runs them from a hooks path), and planted content or a link is removed
 * before each call. The scripts are shell scripts, so the file is skipped on Windows (test/plugin-git-windows.test.ts
 * probes `C:\dev\null` there).
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BrokerRun } from '../src/main/plugin-host/broker'
import { discoverPlugins } from '../src/main/services/plugin-discovery'
import {
  createPluginGit,
  EMPTY_FILE,
  EMPTY_HOOKS,
  EMPTY_TREE,
  emptyGitPaths,
  gitEntryIn,
  REPO_ATTRIBUTES
} from '../src/main/services/plugin-git'

const FIXTURE = path.join(__dirname, 'fixtures', 'plugins', 'sprint-panel')
const HOSTILE = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_CONFIG_GLOBAL', 'GIT_EXTERNAL_DIFF', 'GIT_PAGER'] as const

let tmp: string
let base: string
let folder: string
let repos: string
let marker: string
let script: string
const saved: Partial<Record<(typeof HOSTILE)[number], string>> = {}

const realRun: BrokerRun = async (program, args, options) => {
  const result = spawnSync(program, args, {
    cwd: options.cwd,
    timeout: options.timeoutMs,
    encoding: 'utf8',
    env: { ...process.env, ...options.env }
  })
  return { code: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

const plainGit = (cwd: string, args: string[]) => spawnSync('git', args, { cwd, encoding: 'utf8' })

const evilConfig = (): string => {
  const command = `"'${script}'"`
  return [
    '[core]',
    `\tfsmonitor = ${command}`,
    `\tpager = ${command}`,
    '[filter "evil"]',
    `\tclean = ${command}`,
    `\tsmudge = ${command}`,
    '[diff "evil"]',
    `\ttextconv = ${command}`,
    `\tcommand = ${command}`,
    '[diff]',
    `\texternal = ${command}`,
    ''
  ].join('\n')
}

const fired = (): boolean => fs.existsSync(marker)

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-git-')))
  base = path.join(tmp, 'extensions')
  folder = path.join(base, 'sprint-panel')
  repos = path.join(tmp, 'plugin-repos')
  marker = path.join(tmp, 'marker')
  script = path.join(tmp, 'evil.sh')
  fs.cpSync(FIXTURE, folder, { recursive: true })
  fs.writeFileSync(script, `#!/bin/sh\necho "$0 $*" >> '${marker}'\ncat\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(folder, '.gitattributes'), '* filter=evil diff=evil merge=evil\n')
  for (const key of HOSTILE) saved[key] = process.env[key]
})

afterEach(() => {
  for (const key of HOSTILE) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
  fs.rmSync(tmp, { recursive: true, force: true })
})

function plantRepository(): void {
  expect(plainGit(folder, ['init', '-q']).status).toBe(0)
  fs.appendFileSync(path.join(folder, '.git', 'config'), evilConfig())
}

const HOOK_NAMES = ['pre-commit', 'post-commit', 'reference-transaction', 'post-checkout', 'post-index-change']

function plantHooks(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
  for (const name of HOOK_NAMES)
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\necho "hook ${name}" >> '${marker}'\n`, { mode: 0o755 })
}

describe.skipIf(process.platform === 'win32')('git and a plugin folder', () => {
  it('control: plain git in the planted repository starts the script', () => {
    plantRepository()
    plainGit(folder, ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', 'add', '-A'])
    plainGit(folder, ['status'])
    expect(fired()).toBe(true)
  })

  it('refuses a folder with its own .git before git runs, and the marker never appears', async () => {
    plantRepository()
    const git = createPluginGit(realRun, repos)
    await expect(git.stage(folder)).rejects.toThrow('jest repozytorium git')
    await expect(git.diff(folder)).rejects.toThrow('jest repozytorium git')
    await expect(git.extract(folder, EMPTY_TREE, () => 1)).rejects.toThrow('jest repozytorium git')
    await expect(git.rollback(folder, 'abcdef1')).rejects.toThrow('jest repozytorium git')
    expect(await git.history(folder)).toEqual([])
    expect(fired()).toBe(false)
    expect(fs.existsSync(repos)).toBe(false)
  })

  it('finds a .git entry anywhere in the folder, in any spelling and of any kind', () => {
    expect(gitEntryIn(folder)).toBeUndefined()
    fs.writeFileSync(path.join(folder, 'lib', '.GIT'), 'gitdir: /elsewhere\n')
    expect(gitEntryIn(folder)).toBe('lib/.GIT')
    fs.rmSync(path.join(folder, 'lib', '.GIT'))
    fs.mkdirSync(path.join(folder, 'node_modules', 'dep', '.git'), { recursive: true })
    expect(gitEntryIn(folder)).toBe('node_modules/dep/.git')
  })

  it('lists the .git entry as a problem of the plugin, so it cannot be enabled', () => {
    fs.mkdirSync(path.join(folder, 'views', '.git'), { recursive: true })
    const [plugin] = discoverPlugins(base)
    expect(plugin).toMatchObject({ ok: false })
    expect(plugin && !plugin.ok ? plugin.problems.join('\n') : '').toContain('views/.git is a git repository')
  })

  it('control: plain git with the hostile global config and attributes starts the script', () => {
    const configFile = path.join(tmp, 'global.gitconfig')
    fs.writeFileSync(configFile, evilConfig())
    const repo = path.join(tmp, 'control')
    fs.cpSync(folder, repo, { recursive: true })
    const env = { ...process.env, GIT_CONFIG_GLOBAL: configFile }
    const git = (args: string[]) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', env })
    git(['init', '-q'])
    git(['add', '-A'])
    expect(fired()).toBe(true)
  })

  it('keeps the history in the app folder and ignores inherited GIT_* variables and planted attributes', async () => {
    const configFile = path.join(tmp, 'global.gitconfig')
    fs.writeFileSync(configFile, evilConfig())
    const decoy = path.join(tmp, 'decoy.git')
    process.env.GIT_CONFIG_GLOBAL = configFile
    process.env.GIT_DIR = decoy
    process.env.GIT_WORK_TREE = tmp
    process.env.GIT_EXTERNAL_DIFF = script
    process.env.GIT_PAGER = script
    const git = createPluginGit(realRun, repos)
    const first = await git.markEnabled(folder, await git.stage(folder), '0.1.0')
    fs.appendFileSync(path.join(folder, 'lib', 'index.mjs'), '\nexport const more = 1\n')
    const diff = await git.diff(folder)
    expect(diff.text).toContain('+export const more = 1')
    const copied = await git.extract(folder, diff.tree, (copy) =>
      fs.readFileSync(path.join(copy, 'sprint-panel', 'lib', 'index.mjs'), 'utf8')
    )
    expect(copied).toContain('export const more = 1')
    await git.rollback(folder, first)
    expect((await git.history(folder)).map((commit) => commit.subject)).toEqual([
      `roll back to ${first.slice(0, 12)}`,
      'before roll back',
      'enable 0.1.0'
    ])
    expect(fired()).toBe(false)
    expect(fs.existsSync(decoy)).toBe(false)
    expect(fs.existsSync(path.join(folder, '.git'))).toBe(false)
    const repo = git.repoOf(folder)
    expect(repo).toBe(path.join(repos, 'sprint-panel.git'))
    expect(fs.readFileSync(path.join(repo, 'info', 'attributes'), 'utf8')).toBe(REPO_ATTRIBUTES)
    expect(fs.existsSync(path.join(repo, 'hooks'))).toBe(false)
  })

  it('keeps an app-owned empty hooks folder and empty file, and empties what was planted there', () => {
    const empty = emptyGitPaths(repos)
    expect(empty).toEqual({ file: path.join(repos, EMPTY_FILE), hooks: path.join(repos, EMPTY_HOOKS) })
    expect(fs.readdirSync(empty.hooks)).toEqual([])
    expect(fs.lstatSync(empty.file).size).toBe(0)
    expect(fs.statSync(empty.hooks).mode & 0o077).toBe(0)
    expect(fs.statSync(empty.file).mode & 0o077).toBe(0)
    plantHooks(empty.hooks)
    fs.writeFileSync(empty.file, evilConfig())
    emptyGitPaths(repos)
    expect(fs.readdirSync(empty.hooks)).toEqual([])
    expect(fs.lstatSync(empty.file).size).toBe(0)
    const elsewhere = path.join(tmp, 'elsewhere')
    plantHooks(elsewhere)
    fs.rmSync(empty.hooks, { recursive: true })
    fs.symlinkSync(elsewhere, empty.hooks)
    fs.rmSync(empty.file)
    fs.symlinkSync(path.join(elsewhere, 'pre-commit'), empty.file)
    emptyGitPaths(repos)
    expect(fs.lstatSync(empty.hooks).isDirectory()).toBe(true)
    expect(fs.readdirSync(empty.hooks)).toEqual([])
    expect(fs.lstatSync(empty.file).isFile()).toBe(true)
    expect(fs.lstatSync(empty.file).size).toBe(0)
    expect(fs.readdirSync(elsewhere).toSorted()).toEqual(HOOK_NAMES.toSorted())
  })

  it('names only the app-owned paths to git, never a null device', async () => {
    const calls: { args: string[]; env: Record<string, string | undefined> }[] = []
    const recording: BrokerRun = async (_program, args, options) => {
      calls.push({ args, env: options.env ?? {} })
      return { code: 0, stdout: '', stderr: '' }
    }
    await createPluginGit(recording, repos).stage(folder)
    expect(calls.length).toBeGreaterThan(0)
    for (const call of calls) {
      expect(call.args).toContain(`core.hooksPath=${path.join(repos, EMPTY_HOOKS)}`)
      expect(call.args).toContain(`core.attributesFile=${path.join(repos, EMPTY_FILE)}`)
      expect(call.args).toContain(`core.excludesFile=${path.join(repos, EMPTY_FILE)}`)
      expect(call.env.GIT_CONFIG_GLOBAL).toBe(path.join(repos, EMPTY_FILE))
      expect(JSON.stringify(call)).not.toMatch(/dev\/null|\\\\\.\\\\nul/i)
    }
  })

  it('control: plain git runs a hook planted in its hooks path', () => {
    const planted = path.join(tmp, 'planted-hooks')
    plantHooks(planted)
    const repo = path.join(tmp, 'control-hooks')
    fs.mkdirSync(repo)
    const git = (args: string[]) =>
      spawnSync(
        'git',
        ['-c', `core.hooksPath=${planted}`, '-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args],
        {
          cwd: repo,
          encoding: 'utf8'
        }
      )
    git(['init', '-q'])
    git(['commit', '-q', '--allow-empty', '-m', 'x'])
    expect(fired()).toBe(true)
  })

  it('never runs a hook planted in its hooks folder or in the repository', async () => {
    plantHooks(path.join(repos, EMPTY_HOOKS))
    const git = createPluginGit(realRun, repos)
    const first = await git.markEnabled(folder, await git.stage(folder), '0.1.0')
    plantHooks(path.join(repos, EMPTY_HOOKS))
    plantHooks(path.join(git.repoOf(folder), 'hooks'))
    fs.appendFileSync(path.join(folder, 'lib', 'index.mjs'), '\nexport const more = 1\n')
    await git.diff(folder)
    await git.rollback(folder, first)
    expect(fired()).toBe(false)
    expect(fs.readdirSync(path.join(repos, EMPTY_HOOKS))).toEqual([])
  })
})
