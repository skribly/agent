/*
 * Tests of the cmd.exe line for a Windows batch file: metacharacters in an argument stay text (escaped with `^` and
 * quoted the way the C runtime reads them), npm shims under node_modules/.bin get the double escape, a line break is
 * refused, and on Windows run() and windowsCommand use the line instead of `shell: true`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const execFile = vi.fn<(...args: unknown[]) => { stdin: null }>((...args: unknown[]) => {
  const done = args.at(-1) as (error: null, stdout: string, stderr: string) => void
  done(null, 'ok', '')
  return { stdin: null }
})
vi.mock('node:child_process', async (load) => ({ ...(await load<object>()), execFile }))
import { cmdInvocation, escapeArgument, escapeCommand, isBatchFile } from '../src/shared/win-cmd'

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
