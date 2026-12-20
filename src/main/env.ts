/*
 * Provides process environment and command execution helpers for the main process.
 * It locates executables and runs or spawns external programs with controlled environment data.
 *
 * An app started from Finder, the Dock or the Start menu gets a trimmed PATH without the nvm, Homebrew, npm -g or
 * ~/.local/bin folders, so `claude`, `codex` and `git` of the user would not be found. Once at startup the environment of
 * the login shell is read and merged with ours: its PATH comes first, and the folders the app was started with stay
 * after it, so a PATH set by the terminal that launched the app is not lost. Programs run without a shell (arguments
 * are not interpreted), with a time limit and a cap on the output size. On Windows a batch file (an npm shim such as
 * `claude.cmd`) can only run through cmd.exe, so windowsCommand builds a cmd.exe line for it with every argument quoted
 * and escaped (src/shared/win-cmd.ts) instead of `shell: true`, which would let `&` or `|` in an argument run as a
 * command. An npm shim (`claude.cmd`, `codex.cmd`, `gemini.cmd`) is not run through cmd.exe at all: node starts the
 * script the shim names, so the arguments, a multi-line prompt too, reach it unchanged. A shim that only starts one
 * `.exe` with its arguments (pnpm, Bun, Scoop) starts that program directly for the same reason; only another batch
 * file goes through cmd.exe, and there an argument with a line break is still refused.
 */
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cmdInvocation, exeShimTarget, isBatchFile, npmShimScript } from '@shared/win-cmd'

export async function loadShellEnv(): Promise<void> {
  if (process.platform === 'win32') return
  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
  const marker = '__SKRIBLY_ENV__'
  const out = await new Promise<string>((resolve) => {
    const child = spawn(shell, ['-ilc', `echo ${marker}; env; echo ${marker}`], {
      env: { ...process.env, DISABLE_AUTO_UPDATE: 'true' }
    })
    let text = ''
    const timer = setTimeout(() => child.kill(), 5000)
    child.stdout.on('data', (d) => (text += d))
    child.on('close', () => {
      clearTimeout(timer)
      resolve(text)
    })
    child.on('error', () => resolve(''))
  })
  const body = out.split(marker)[1]
  if (!body) return
  const launched = (process.env.PATH || '').split(path.delimiter)
  for (const line of body.split('\n')) {
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq)
    if (key === 'PATH' || !(key in process.env)) process.env[key] = line.slice(eq + 1)
  }
  const extra = [path.join(os.homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin']
  const parts = new Set((process.env.PATH || '').split(path.delimiter))
  for (const dir of launched) if (dir) parts.add(dir)
  for (const dir of extra) if (fs.existsSync(dir)) parts.add(dir)
  process.env.PATH = [...parts].join(path.delimiter)
}

export function which(command: string): string | undefined {
  const exts = process.platform === 'win32' ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : ['']
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue
    for (const ext of exts) {
      const full = path.join(dir, command + ext.toLowerCase())
      const fullUpper = path.join(dir, command + ext)
      for (const candidate of [full, fullUpper]) {
        try {
          if (fs.statSync(candidate).isFile()) return candidate
        } catch {}
      }
    }
  }
  return undefined
}

const isFile = (file: string): boolean => {
  try {
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

function npmShim(file: string): { node: string; script: string } | undefined {
  let text: string
  try {
    if (fs.statSync(file).size > 64 * 1024) return undefined
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
  const relative = npmShimScript(text)
  if (!relative) return undefined
  const dir = path.dirname(file)
  const script = path.join(dir, ...relative.split(/[\\/]/))
  if (!isFile(script)) return undefined
  const own = path.join(dir, 'node.exe')
  const node = isFile(own) ? own : which('node')
  return node && /\.exe$/i.test(node) ? { node, script } : undefined
}

function exeShim(file: string): string | undefined {
  let text: string
  try {
    if (fs.statSync(file).size > 64 * 1024) return undefined
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
  const target = exeShimTarget(text)
  if (!target) return undefined
  const dir = path.dirname(file)
  const expanded = target.replace(/%~dp0|%dp0%/gi, `${dir}${path.sep}`)
  if (/%/.test(expanded)) return undefined
  const local = expanded.replace(/[\\/]+/g, path.sep)
  const program = path.win32.isAbsolute(expanded) || path.isAbsolute(local) ? local : path.join(dir, local)
  return isFile(program) ? program : undefined
}

export function runsThroughCmd(file: string): boolean {
  return process.platform === 'win32' && isBatchFile(file) && !npmShim(file) && !exeShim(file)
}

export function windowsCommand(
  file: string,
  args: readonly string[]
): { file: string; args: string[]; windowsVerbatimArguments?: true } {
  if (process.platform !== 'win32' || !isBatchFile(file)) return { file, args: [...args] }
  const shim = npmShim(file)
  if (shim) return { file: shim.node, args: [shim.script, ...args] }
  const program = exeShim(file)
  if (program) return { file: program, args: [...args] }
  return cmdInvocation(file, args, process.env.ComSpec || 'cmd.exe')
}

export interface RunResult {
  code: number
  stdout: string
  stderr: string
}

export function run(
  file: string,
  args: string[],
  opts: {
    cwd?: string
    timeout?: number
    input?: string
    maxBuffer?: number
    env?: Record<string, string | undefined>
  } = {}
): Promise<RunResult> {
  return new Promise((resolve) => {
    let command: ReturnType<typeof windowsCommand>
    try {
      command = windowsCommand(file, args)
    } catch (error) {
      resolve({ code: 1, stdout: '', stderr: (error as Error).message })
      return
    }
    const child = execFile(
      command.file,
      command.args,
      {
        cwd: opts.cwd,
        timeout: opts.timeout ?? 30_000,
        maxBuffer: opts.maxBuffer ?? 32 * 1024 * 1024,
        env: opts.env ? { ...process.env, ...opts.env } : process.env,
        windowsHide: true,
        windowsVerbatimArguments: command.windowsVerbatimArguments
      },
      (error, stdout, stderr) => {
        const code = error
          ? typeof (error as NodeJS.ErrnoException).code === 'number'
            ? Number((error as NodeJS.ErrnoException).code)
            : 1
          : 0
        resolve({ code, stdout: String(stdout), stderr: String(stderr || (error && !stderr ? error.message : '')) })
      }
    )
    if (opts.input !== undefined) {
      child.stdin?.end(opts.input)
    }
  })
}
