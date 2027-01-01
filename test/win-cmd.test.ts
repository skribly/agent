/*
 * Tests of the cmd.exe line for a Windows batch file: metacharacters in an argument stay text (escaped with `^` and
 * quoted the way the C runtime reads them), npm shims under node_modules/.bin get the double escape, a line break is
 * refused, and on Windows run() and windowsCommand use the line instead of `shell: true`. An npm shim is started as
 * node with its script instead, so a multi-line prompt arrives whole. A shim that only starts one `.exe` (pnpm, Bun,
 * Scoop) starts that program directly, for the same reason. The launcher of the Cursor CLI is replaced with the node.exe of
 * its newest complete release.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const execFile = vi.fn<(...args: unknown[]) => { stdin: null }>((...args: unknown[]) => {
  const done = args.at(-1) as (error: null, stdout: string, stderr: string) => void
  done(null, 'ok', '')
  return { stdin: null }
})
vi.mock('node:child_process', async (load) => ({ ...(await load<object>()), execFile }))
import {
  cmdInvocation,
  cursorReleases,
  escapeArgument,
  escapeCommand,
  exeShimTarget,
  isBatchFile,
  npmShimScript
} from '../src/shared/win-cmd'

describe('escapeArgument', () => {
  it('quotes and escapes every cmd.exe metacharacter', () => {
    expect(escapeArgument('plain')).toBe('^"plain^"')
    expect(escapeArgument('a & calc')).toBe('^"a^ ^&^ calc^"')
    expect(escapeArgument('x|y>z<w')).toBe('^"x^|y^>z^<w^"')
    expect(escapeArgument('%PATH%!x!')).toBe('^"^%PATH^%^!x^!^"')
    expect(escapeArgument('(a)^b')).toBe('^"^(a^)^^b^"')
  })

  it('keeps quotes and backslashes as the C runtime reads them', () => {
    expect(escapeArgument('say "hi"')).toBe('^"say^ \\^"hi\\^"^"')
    expect(escapeArgument('C:\\dir\\')).toBe('^"C:\\dir\\\\^"')
    expect(escapeArgument('a\\"b')).toBe('^"a\\\\\\^"b^"')
    expect(escapeArgument('')).toBe('^"^"')
  })

  it('escapes twice for an npm shim', () => {
    expect(escapeArgument('a&b', true)).toBe('^^^"a^^^&b^^^"')
  })

  it('refuses a line break, which ends the command whatever the quoting', () => {
    expect(() => escapeArgument('one\ntwo')).toThrow(/nowej linii/)
    expect(() => escapeArgument('one\rtwo')).toThrow(/nowej linii/)
  })
})

describe('cmdInvocation', () => {
  it('runs cmd.exe with one quoted line and verbatim arguments', () => {
    expect(cmdInvocation('C:\\Program Files\\code.cmd', ['C:\\a & b'])).toEqual({
      file: 'cmd.exe',
      args: ['/d', '/s', '/c', '"C:\\Program^ Files\\code.cmd ^"C:\\a^ ^&^ b^""'],
      windowsVerbatimArguments: true
    })
  })

  it('double escapes the arguments of a node_modules/.bin shim and takes another ComSpec', () => {
    const shim = cmdInvocation('C:\\p\\node_modules\\.bin\\tool.cmd', ['a|b'], 'C:\\Windows\\System32\\cmd.exe')
    expect(shim.file).toBe('C:\\Windows\\System32\\cmd.exe')
    expect(shim.args[3]).toBe('"C:\\p\\node_modules\\.bin\\tool.cmd ^^^"a^^^|b^^^""')
  })

  it('knows a batch file', () => {
    expect(['x.cmd', 'X.BAT', 'a\\b.Cmd'].map(isBatchFile)).toEqual([true, true, true])
    expect(['x.exe', 'cmd', 'x.cmd.txt'].map(isBatchFile)).toEqual([false, false, false])
    expect(escapeCommand('C:\\a b\\x.cmd')).toBe('C:\\a^ b\\x.cmd')
  })
})

const onWindows = () => Object.defineProperty(process, 'platform', { value: 'win32' })

describe('run and windowsCommand on Windows', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  afterEach(() => {
    if (platform) Object.defineProperty(process, 'platform', platform)
    execFile.mockClear()
  })

  it('runs a batch file through an escaped cmd.exe line, never with shell: true', async () => {
    onWindows()
    const { run } = await import('../src/main/env')
    await run('C:\\npm\\claude.cmd', ['-p', 'fix it & del /q *'])
    const [file, args, options] = execFile.mock.calls[0] as [string, string[], Record<string, unknown>]
    expect(file).toMatch(/cmd\.exe$/i)
    expect(args.slice(0, 3)).toEqual(['/d', '/s', '/c'])
    expect(args[3]).toBe('"C:\\npm\\claude.cmd ^"-p^" ^"fix^ it^ ^&^ del^ /q^ ^*^""')
    expect(options['windowsVerbatimArguments']).toBe(true)
    expect(options['shell']).toBeUndefined()
  })

  it('answers a failed run for an argument with a line break, without starting anything', async () => {
    onWindows()
    const { run } = await import('../src/main/env')
    expect((await run('C:\\npm\\codex.cmd', ['one\ntwo'])).code).toBe(1)
    expect(execFile).not.toHaveBeenCalled()
  })

  it('leaves an .exe and every other system alone', async () => {
    const { windowsCommand } = await import('../src/main/env')
    expect(windowsCommand('C:\\git\\git.cmd', ['a&b']).file).toBe('C:\\git\\git.cmd')
    onWindows()
    expect(windowsCommand('C:\\git\\git.exe', ['a&b'])).toEqual({ file: 'C:\\git\\git.exe', args: ['a&b'] })
  })
})

const SHIM = [
  '@ECHO off',
  'GOTO start',
  ':find_dp0',
  'SET dp0=%~dp0',
  'EXIT /b',
  ':start',
  'SETLOCAL',
  'CALL :find_dp0',
  'IF EXIST "%dp0%\\node.exe" (',
  '  SET "_prog=%dp0%\\node.exe"',
  ') ELSE (',
  '  SET "_prog=node"',
  '  SET PATHEXT=%PATHEXT:;.JS;=;%',
  ')',
  'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@acme\\agent\\cli.js" %*'
].join('\r\n')

function shimDir(withNode: boolean): { dir: string; shim: string; script: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'win-shim-'))
  const script = path.join(dir, 'node_modules', '@acme', 'agent', 'cli.js')
  fs.mkdirSync(path.dirname(script), { recursive: true })
  fs.writeFileSync(script, '')
  if (withNode) fs.writeFileSync(path.join(dir, 'node.exe'), '')
  const shim = path.join(dir, 'agent.cmd')
  fs.writeFileSync(shim, SHIM)
  return { dir, shim, script }
}

describe('npm shims on Windows', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  const PATH = process.env.PATH
  afterEach(() => {
    if (platform) Object.defineProperty(process, 'platform', platform)
    process.env.PATH = PATH
    execFile.mockClear()
  })

  it('reads the script of a cmd-shim file', () => {
    expect(npmShimScript(SHIM)).toBe('node_modules\\@acme\\agent\\cli.js')
    expect(npmShimScript('"%~dp0\\..\\tool\\bin\\x.mjs" %*')).toBe('..\\tool\\bin\\x.mjs')
    expect(npmShimScript('@echo off\r\nnode x.js %*')).toBeUndefined()
  })

  it('starts node with the script, so a multi-line prompt reaches the agent whole', async () => {
    const { shim, script, dir } = shimDir(true)
    onWindows()
    const { run } = await import('../src/main/env')
    const prompt = 'First line & more\nSecond line | rest\r\nThird "quoted" line'
    expect((await run(shim, ['-p', prompt])).code).toBe(0)
    const [file, args, options] = execFile.mock.calls[0] as [string, string[], Record<string, unknown>]
    expect(file).toBe(path.join(dir, 'node.exe'))
    expect(args).toEqual([script, '-p', prompt])
    expect(options['windowsVerbatimArguments']).toBeUndefined()
  })

  it('takes node.exe from PATH when the shim folder has none', async () => {
    const { shim, script } = shimDir(false)
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'win-node-'))
    fs.writeFileSync(path.join(bin, 'node.exe'), '')
    process.env.PATH = bin
    onWindows()
    const { windowsCommand } = await import('../src/main/env')
    expect(windowsCommand(shim, ['a\nb'])).toEqual({ file: path.join(bin, 'node.exe'), args: [script, 'a\nb'] })
  })

  it('falls back to the escaped cmd.exe line when the script is missing', async () => {
    const { shim, script } = shimDir(true)
    fs.rmSync(script)
    onWindows()
    const { windowsCommand } = await import('../src/main/env')
    expect(windowsCommand(shim, ['x']).windowsVerbatimArguments).toBe(true)
    expect(() => windowsCommand(shim, ['a\nb'])).toThrow(/nowej linii/)
  })
})

function exeShimFile(body: string, programs: string[]): { shim: string; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'win-exe-shim-'))
  for (const program of programs) {
    fs.mkdirSync(path.dirname(path.join(dir, program)), { recursive: true })
    fs.writeFileSync(path.join(dir, program), '')
  }
  const shim = path.join(dir, 'agent.cmd')
  fs.writeFileSync(shim, body)
  return { shim, dir }
}

const launcher = (releases: Record<string, string[]>): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'win-cursor-'))
  for (const [release, files] of Object.entries(releases)) {
    fs.mkdirSync(path.join(dir, release), { recursive: true })
    for (const name of files) fs.writeFileSync(path.join(dir, release, name), '')
  }
  const file = path.join(dir, 'cursor-agent.cmd')
  fs.writeFileSync(
    file,
    '@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0cursor-agent.ps1" %*\r\n'
  )
  return file
}

describe('the launcher of the Cursor CLI', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  afterEach(() => {
    if (platform) Object.defineProperty(process, 'platform', platform)
  })

  it('orders the releases from the newest and leaves out an unfinished update', () => {
    expect(
      cursorReleases(['2026.9.2-a', '2026.11.30-b', '2026.12.24-c.new', '2026.10.1-d.previous', 'tmp', '2026.11.4-e'])
    ).toEqual(['2026.11.30-b', '2026.11.4-e', '2026.9.2-a'])
  })

  it('starts the newest complete release, so a multi-line prompt arrives whole', async () => {
    const both = ['node.exe', 'index.js']
    const file = launcher({
      'versions/2026.9.2-a': both,
      'versions/2026.11.30-b': both,
      'versions/2026.12.24-c': ['node.exe']
    })
    onWindows()
    const { runsThroughCmd, windowsCommand } = await import('../src/main/env')
    const home = path.join(path.dirname(file), 'versions', '2026.11.30-b')
    expect(windowsCommand(file, ['-p', 'a & b\n%PATH%'])).toEqual({
      file: path.join(home, 'node.exe'),
      args: [path.join(home, 'index.js'), '-p', 'a & b\n%PATH%']
    })
    expect(runsThroughCmd(file)).toBe(false)
  })

  it('takes the program beside the launcher first and keeps cmd.exe when there is none', async () => {
    const beside = launcher({ '.': ['node.exe', 'index.js'] })
    const empty = launcher({})
    onWindows()
    const { windowsCommand } = await import('../src/main/env')
    expect(windowsCommand(beside, []).file).toBe(path.join(path.dirname(beside), 'node.exe'))
    expect(windowsCommand(empty, ['x']).windowsVerbatimArguments).toBe(true)
  })
})

describe('shims that start one .exe', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')
  afterEach(() => {
    if (platform) Object.defineProperty(process, 'platform', platform)
  })

  it('reads the program of pnpm, Bun and Scoop shims', () => {
    expect(exeShimTarget('@echo off\r\n"%~dp0\\claude.exe"   %*\r\n')).toBe('%~dp0\\claude.exe')
    expect(exeShimTarget('@"%~dp0\\gemini.exe" %*')).toBe('%~dp0\\gemini.exe')
    expect(exeShimTarget('@echo off\n"C:\\scoop\\apps\\codex\\current\\codex.exe" %*\n')).toBe(
      'C:\\scoop\\apps\\codex\\current\\codex.exe'
    )
    expect(exeShimTarget('@echo off\r\n"%~dp0\\x.exe" %1 %2 %3 %4 %5 %6 %7 %8 %9')).toBe('%~dp0\\x.exe')
  })

  it('leaves a batch file that does more than start the program', () => {
    expect(exeShimTarget('@echo off\r\nset FOO=1\r\n"%~dp0\\x.exe" %*')).toBeUndefined()
    expect(exeShimTarget('"%~dp0\\x.exe" %* & del /q *')).toBeUndefined()
    expect(exeShimTarget('"%~dp0\\x.cmd" %*')).toBeUndefined()
    expect(exeShimTarget('@echo off')).toBeUndefined()
  })

  it('starts the program directly, so a multi-line prompt reaches it whole', async () => {
    const { shim, dir } = exeShimFile('@echo off\r\n"%~dp0\\claude.exe"   %*\r\n', ['claude.exe'])
    onWindows()
    const { run } = await import('../src/main/env')
    const prompt = 'First line & more\nSecond line | rest'
    expect((await run(shim, ['-p', prompt])).code).toBe(0)
    const [file, args, options] = execFile.mock.calls.at(-1) as [string, string[], Record<string, unknown>]
    expect(file).toBe(path.join(dir, 'claude.exe'))
    expect(args).toEqual(['-p', prompt])
    expect(options['windowsVerbatimArguments']).toBeUndefined()
  })

  it('falls back to cmd.exe when the program is missing or the path has another variable', async () => {
    const missing = exeShimFile('@echo off\r\n"%~dp0\\gone.exe" %*\r\n', [])
    const variable = exeShimFile('@echo off\r\n"%LOCALAPPDATA%\\x.exe" %*\r\n', [])
    onWindows()
    const { windowsCommand } = await import('../src/main/env')
    expect(windowsCommand(missing.shim, ['x']).windowsVerbatimArguments).toBe(true)
    expect(windowsCommand(variable.shim, ['x']).windowsVerbatimArguments).toBe(true)
  })
})
