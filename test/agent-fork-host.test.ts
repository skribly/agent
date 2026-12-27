/*
 * Tests of the Electron side of the fork path (src/main/plugin-host/fork.ts and src/main/fork-build.ts) with Electron
 * replaced by the stand-in of test/helpers/electron.ts. The worktree's Electron is the file `path.txt` names inside
 * `node_modules/electron/dist`, never a path outside it; the development build gets its own data folder and the fork
 * switch and loses Electron's run-as switch and the renderer address; only an unpackaged start with the switch counts as
 * a fork build. A real process stands in for the development build (node on a folder whose script starts a helper
 * of its own): it gets the worktree and the `--user-data-dir` argument, and a stop ends it and its helper.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-fork-host-')))
process.env.SKRIBLY_DATA_DIR = path.join(tmp, 'data')

vi.mock('electron', async () => import('./helpers/electron'))
vi.mock('../src/main/services/ui-language', () => ({ mt: (text: string) => text }))

const { electronOf, forkEnv, forkRoot, launchDevBuild } = await import('../src/main/plugin-host/fork')
const { isForkBuild } = await import('../src/main/fork-build')

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

afterEach(() => {
  delete process.env.SKRIBLY_FORK_BUILD
})

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('the Electron of a worktree', () => {
  it('is the binary path.txt names inside dist, and nothing outside it', () => {
    const worktree = path.join(tmp, 'wt')
    const dir = path.join(worktree, 'node_modules', 'electron')
    fs.mkdirSync(path.join(dir, 'dist'), { recursive: true })
    expect(electronOf(worktree)).toBeUndefined()
    fs.writeFileSync(path.join(dir, 'dist', 'electron'), '')
    fs.writeFileSync(path.join(dir, 'path.txt'), 'electron')
    expect(electronOf(worktree)).toBe(path.join(dir, 'dist', 'electron'))
    for (const bad of ['../../../bin/sh', '/bin/sh', '']) {
      fs.writeFileSync(path.join(dir, 'path.txt'), bad)
      expect(electronOf(worktree)).toBeUndefined()
    }
  })

  it('lives in the data folder', () => {
    expect(forkRoot()).toBe(path.join(tmp, 'data', 'agent-fork'))
  })
})

describe('the environment of a development build', () => {
  it('has its own data folder and the fork switch, without run-as-node or a renderer address', () => {
    const env = forkEnv('/x/data/quiet', {
      PATH: '/bin',
      [['ELECTRON', 'RUN', 'AS', 'NODE'].join('_')]: '1',
      ELECTRON_RENDERER_URL: 'http://localhost:5173',
      SKRIBLY_DATA_DIR: '/installed/data',
      SKRYBA_DATA_DIR: '/legacy/data'
    })
    expect(env).toEqual({ PATH: '/bin', SKRIBLY_DATA_DIR: '/x/data/quiet', SKRIBLY_FORK_BUILD: '1' })
  })

  it('counts as a fork build only when unpackaged and switched', () => {
    expect(isForkBuild()).toBe(false)
    process.env.SKRIBLY_FORK_BUILD = '1'
    expect(isForkBuild()).toBe(true)
  })
})

describe('a development build process', () => {
  it('gets the worktree and its data folder, and a stop ends it with a helper that ignores the polite signal', async () => {
    const worktree = path.join(tmp, 'dev-worktree')
    fs.mkdirSync(worktree)
    fs.writeFileSync(path.join(worktree, 'package.json'), JSON.stringify({ main: 'dev-build.cjs' }))
    const script = path.join(worktree, 'dev-build.cjs')
    const report = path.join(tmp, 'report.json')
    fs.writeFileSync(
      script,
      [
        "const { spawn } = require('node:child_process')",
        "const fs = require('node:fs')",
        "const helper = spawn(process.execPath, ['-e', 'process.on(\"SIGTERM\", () => {}); console.log(1); setInterval(() => {}, 1000)'], { stdio: ['ignore', 'pipe', 'ignore'] })",
        "helper.stdout.once('data', () => {",
        `fs.writeFileSync(${JSON.stringify(report)}, JSON.stringify({ argv: process.argv.slice(2), helper: helper.pid, fork: process.env.SKRIBLY_FORK_BUILD, data: process.env.SKRIBLY_DATA_DIR }))`,
        "console.log('dev build ready')",
        '})',
        'setInterval(() => {}, 1000)'
      ].join('\n')
    )
    const dataDir = path.join(tmp, 'data', 'agent-fork', 'data', 'quiet')
    const child = launchDevBuild({ electron: process.execPath, worktree, dataDir })
    const output: string[] = []
    const exits: Array<number | null> = []
    child.onOutput((text) => output.push(text))
    child.onExit((code) => exits.push(code))
    await vi.waitFor(() => expect(fs.existsSync(report)).toBe(true), { timeout: 10_000 })
    const seen = JSON.parse(fs.readFileSync(report, 'utf8'))
    expect(seen).toMatchObject({ argv: [`--user-data-dir=${dataDir}`], fork: '1', data: dataDir })
    await vi.waitFor(() => expect(output.join('')).toContain('dev build ready'), { timeout: 10_000 })
    await child.stop()
    expect(exits).toHaveLength(1)
    await vi.waitFor(() => expect(alive(seen.helper)).toBe(false), { timeout: 10_000 })
    await child.stop()
    expect(exits).toHaveLength(1)
  })

  it.skipIf(process.platform === 'win32')('takes its helper with it when it ends on its own', async () => {
    const worktree = path.join(tmp, 'dev-ends')
    fs.mkdirSync(worktree)
    fs.writeFileSync(path.join(worktree, 'package.json'), JSON.stringify({ main: 'dev-build.cjs' }))
    const report = path.join(tmp, 'ends.json')
    fs.writeFileSync(
      path.join(worktree, 'dev-build.cjs'),
      [
        "const helper = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })",
        `require('node:fs').writeFileSync(${JSON.stringify(report)}, String(helper.pid))`,
        'process.exit(0)'
      ].join('\n')
    )
    const child = launchDevBuild({ electron: process.execPath, worktree, dataDir: path.join(tmp, 'ends-data') })
    const exits: Array<number | null> = []
    child.onExit((code) => exits.push(code))
    await vi.waitFor(() => expect(exits).toEqual([0]), { timeout: 10_000 })
    const helper = Number(fs.readFileSync(report, 'utf8'))
    await vi.waitFor(() => expect(alive(helper)).toBe(false), { timeout: 10_000 })
  })
})
