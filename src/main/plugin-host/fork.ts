/*
 * The fork path of the running app (src/main/services/agent-fork.ts) with its Electron parts: everything lives in
 * `agent-fork/` of the data folder; git and npm run through run() of env.ts (an argument list, no shell, a time
 * limit); the GitHub CLI runs with prompts and the update notice off and its own login, which also lends git the
 * credentials for the one push (`gh auth git-credential`, set for that command only); the development build is the
 * worktree's own Electron binary (named by `node_modules/electron/path.txt`) started on the worktree with
 * `--user-data-dir`, SKRIBLY_DATA_DIR and the fork switch, without Electron's run-as switch or a renderer address of
 * the app that starts it, in a process group of its own on macOS and Linux so a stop
 * ends its helpers too (on Windows the whole process tree), first politely and after five seconds by force; when the
 * build itself has ended, by a stop or on its own, whatever is left of its group is killed at once. A
 * development build (the end-to-end checks) may name a stand-in for the install and build steps in
 * SKRIBLY_E2E_FORK_BUILD, which an installed app ignores. Every change goes to the renderer as the event `ext:fork`.
 */
import { app, BrowserWindow, dialog } from 'electron'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { FORK_ENV, FORK_UPSTREAM_URL } from '@shared/agent-fork'
import { emit } from '../bus'
import { refuseWhenQuitting } from '../children'
import { run, which } from '../env'
import { dataDir } from '../store'
import { mt } from '../services/ui-language'
import { createForkService, type ForkProcess } from '../services/agent-fork'

const GH_ENV = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' }
const GIT_ENV = { GIT_TERMINAL_PROMPT: '0' }
const STOP_GRACE_MS = 5000

export const forkRoot = (): string => path.join(dataDir(), 'agent-fork')

export function electronOf(worktree: string): string | undefined {
  const dir = path.join(worktree, 'node_modules', 'electron')
  try {
    const name = fs.readFileSync(path.join(dir, 'path.txt'), 'utf8').trim()
    const file = path.join(dir, 'dist', name)
    return name && !path.isAbsolute(name) && file.startsWith(path.join(dir, 'dist') + path.sep) && fs.existsSync(file)
      ? file
      : undefined
  } catch {
    return undefined
  }
}

const HANDED_DOWN = /^(?:ELECTRON_RUN_AS_|ELECTRON_RENDERER_URL$|SKRYBA_DATA_DIR$|SKRYBA_FORK_BUILD$)/

export const notHandedDown = (env: NodeJS.ProcessEnv): Record<string, undefined> =>
  Object.fromEntries(Object.keys(env).flatMap((key) => (HANDED_DOWN.test(key) ? [[key, undefined]] : [])))

export function forkEnv(dataFolder: string, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, SKRIBLY_DATA_DIR: dataFolder, [FORK_ENV]: '1' }
  for (const key of Object.keys(notHandedDown(base))) delete env[key]
  return env
}

export function launchDevBuild(opts: { electron: string; worktree: string; dataDir: string }): ForkProcess {
  const posix = process.platform !== 'win32'
  refuseWhenQuitting()
  const child = spawn(opts.electron, [opts.worktree, `--user-data-dir=${opts.dataDir}`], {
    cwd: opts.worktree,
    env: forkEnv(opts.dataDir),
    detached: posix,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const signal = (name: NodeJS.Signals) => {
    if (!child.pid) return
    try {
      if (posix) process.kill(-child.pid, name)
      else child.kill(name)
    } catch {}
  }
  let exitCode: number | null | undefined
  const exits: Array<(code: number | null) => void> = []
  const done = new Promise<void>((resolve) => {
    const finish = (code: number | null) => {
      if (exitCode !== undefined) return
      exitCode = code
      for (const listener of exits) listener(code)
      resolve()
    }
    child.once('exit', (code) => {
      if (posix) signal('SIGKILL')
      finish(code)
    })
    child.once('error', () => finish(null))
  })
  return {
    onOutput: (listener) => {
      child.stdout?.on('data', (d) => listener(String(d)))
      child.stderr?.on('data', (d) => listener(String(d)))
    },
    onExit: (listener) => {
      exits.push(listener)
    },
    stop: async () => {
      if (exitCode !== undefined) return
      if (posix) signal('SIGTERM')
      else if (child.pid) await run('taskkill', ['/pid', String(child.pid), '/T', '/F'], { timeout: 15_000 })
      const late = setTimeout(() => signal('SIGKILL'), STOP_GRACE_MS)
      await done
      clearTimeout(late)
    }
  }
}

const quote = (file: string): string | undefined => (file.includes("'") ? undefined : `'${file.replace(/\\/g, '/')}'`)

export const fork = createForkService({
  root: forkRoot(),
  upstreamUrl: FORK_UPSTREAM_URL,
  git: (cwd, args, timeoutMs) => run('git', args, { cwd, timeout: timeoutMs ?? 60_000, env: GIT_ENV }),
  build: async (worktree, step) => {
    const standIn = !app.isPackaged ? process.env.SKRIBLY_E2E_FORK_BUILD : undefined
    if (standIn) {
      const node = which('node')
      if (!node) return { code: 127, stdout: '', stderr: 'node was not found on the PATH' }
      return run(node, [standIn, step, worktree], { cwd: worktree, timeout: 10 * 60_000 })
    }
    const npm = which('npm')
    if (!npm) return { code: 127, stdout: '', stderr: 'npm was not found on the PATH' }
    return run(npm, step === 'install' ? ['ci', '--no-audit', '--no-fund'] : ['run', 'build'], {
      cwd: worktree,
      timeout: 20 * 60_000,
      env: notHandedDown(process.env)
    })
  },
  gh: () => {
    const gh = which('gh')
    return gh ? (args, cwd) => run(gh, args, { cwd, timeout: 120_000, env: GH_ENV }) : undefined
  },
  credential: () => {
    const gh = which('gh')
    const quoted = gh ? quote(gh) : undefined
    return quoted ? `!${quoted} auth git-credential` : undefined
  },
  pushUrl: (fullName) => `https://github.com/${fullName}.git`,
  electronOf,
  launch: launchDevBuild,
  publish: (state) => emit('ext:fork', state)
})

export async function forkSourcePick(): Promise<string | null> {
  const options = {
    title: mt('Wskaż folder ze źródłem Skribly Agent'),
    properties: ['openDirectory' as const]
  }
  const win = BrowserWindow.getFocusedWindow()
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
}
