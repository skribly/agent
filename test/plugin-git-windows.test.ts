/*
 * Probes the plugin history on Windows against hooks planted at `\dev\null` (src/main/services/plugin-git.ts). Git for
 * Windows reads a hooks path of `/dev/null` as the folder `dev\null` at the root of the current drive, so anyone who
 * can create `C:\dev\null\pre-commit` would run code when a plugin's history is committed. The test plants hook
 * scripts that append to a marker file at `\dev\null` of the drives of the temporary folder and of the working folder,
 * reports whether a plain git commit with `core.hooksPath=/dev/null` runs them (the control, printed, not asserted), then
 * stages, enables, diffs and rolls back a plugin and checks that the marker never appears and the app's hooks folder
 * stays empty. It writes outside its temporary folder, so it runs only on Windows with SKRIBLY_WINDOWS_HOOK_PROBE=1
 * (the e2e windows-latest job of ci.yml) and removes what it planted.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BrokerRun } from '../src/main/plugin-host/broker'
import { createPluginGit, EMPTY_HOOKS } from '../src/main/services/plugin-git'

const FIXTURE = path.join(__dirname, 'fixtures', 'plugins', 'sprint-panel')
const HOOK_NAMES = ['pre-commit', 'post-commit', 'reference-transaction', 'post-checkout', 'post-index-change']
const probing = process.platform === 'win32' && process.env.SKRIBLY_WINDOWS_HOOK_PROBE === '1'

let tmp: string
let marker: string
const created: string[] = []

const realRun: BrokerRun = async (program, args, options) => {
  const result = spawnSync(program, args, {
    cwd: options.cwd,
    timeout: options.timeoutMs,
    encoding: 'utf8',
    env: { ...process.env, ...options.env }
  })
  return { code: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

const fired = (): boolean => fs.existsSync(marker)

function plantAtDevNull(root: string): void {
  const dev = path.join(root, 'dev')
  if (!fs.existsSync(dev)) created.push(dev)
  const dir = path.join(dev, 'null')
  fs.mkdirSync(dir, { recursive: true })
  const target = marker.replace(/\\/g, '/')
  for (const name of HOOK_NAMES)
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\necho "hook ${name} $PWD" >> '${target}'\n`, { mode: 0o755 })
}

describe.runIf(probing)('plugin history on Windows against hooks at \\dev\\null', () => {
  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-git-win-')))
    marker = path.join(tmp, 'marker')
    for (const root of new Set([path.parse(tmp).root, path.parse(process.cwd()).root])) plantAtDevNull(root)
  })

  afterEach(() => {
    for (const root of new Set([path.parse(tmp).root, path.parse(process.cwd()).root]))
      for (const name of HOOK_NAMES) fs.rmSync(path.join(root, 'dev', 'null', name), { force: true })
    for (const dev of created.splice(0)) fs.rmSync(dev, { recursive: true, force: true })
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('control: reports whether plain git with core.hooksPath=/dev/null runs the planted hooks', () => {
    const repo = path.join(tmp, 'control')
    fs.mkdirSync(repo)
    const git = (args: string[]) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' })
    expect(git(['init', '-q']).status).toBe(0)
    const commit = git([
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t.invalid',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'x'
    ])
    process.stdout.write(
      `control: plain git commit with core.hooksPath=/dev/null exited ${commit.status} (${commit.stderr.trim()}) and ${fired() ? `RAN the planted hooks:\n${fs.readFileSync(marker, 'utf8')}` : 'ran no planted hook'}\n`
    )
    expect(fs.existsSync(path.join(path.parse(tmp).root, 'dev', 'null', 'pre-commit'))).toBe(true)
  })

  it('never runs a hook planted at \\dev\\null while it stages, enables, diffs and rolls back a plugin', async () => {
    const base = path.join(tmp, 'extensions')
    const folder = path.join(base, 'sprint-panel')
    const repos = path.join(tmp, 'plugin-repos')
    fs.cpSync(FIXTURE, folder, { recursive: true })
    const git = createPluginGit(realRun, repos)
    const first = await git.markEnabled(folder, await git.stage(folder), '0.1.0')
    fs.appendFileSync(path.join(folder, 'lib', 'index.mjs'), '\nexport const more = 1\n')
    expect((await git.diff(folder)).text).toContain('+export const more = 1')
    await git.rollback(folder, first)
    expect((await git.history(folder)).length).toBe(3)
    expect(fired()).toBe(false)
    expect(fs.readdirSync(path.join(repos, EMPTY_HOOKS))).toEqual([])
  })
})
