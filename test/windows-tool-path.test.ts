/*
 * Tests how the app finds a program right after its installer ran: the folders the installers use, the PATH built from
 * them without repeats, the end of an install (the sign-in comes next, or the program is still missing), and the PowerShell options of a panel
 * that starts a tool.
 */
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as EnvModule from '../src/main/env'
import type * as LoginModule from '../src/main/services/agent-login'
import type * as PtyModule from '../src/main/services/pty'

const h = vi.hoisted(() => ({
  emit: vi.fn<(...args: unknown[]) => void>(),
  refreshPath: vi.fn<() => Promise<void>>(async () => undefined),
  signedIn: vi.fn<() => Promise<boolean>>(async () => true),
  found: undefined as string | undefined
}))

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/bus', () => ({ emit: h.emit }))
vi.mock('../src/main/env', async (original) => ({
  ...(await original<typeof EnvModule>()),
  refreshPath: h.refreshPath,
  which: (command: string) => (command === 'npm' ? '/bin/npm' : h.found)
}))
vi.mock('../src/main/services/pty', async (original) => ({
  ...(await original<typeof PtyModule>()),
  createTerminal: async () => ({ id: 't1' }),
  outputMark: () => 0,
  outputSince: () => '__SKRIBLY_INSTALL_0__',
  writeTerminal: () => undefined
}))

vi.mock('../src/main/services/agent-login', async (original) => ({
  ...(await original<typeof LoginModule>()),
  signedIn: h.signedIn
}))

const { toolFolders, withFolders } = await import('../src/main/env')
const { installTool } = await import('../src/main/services/install')
const { windowsShell } = await import('../src/main/services/pty')

describe('folders of the installers', () => {
  it('knows where the Windows installers put their programs', () => {
    const folders = toolFolders('win32', { LOCALAPPDATA: 'L', APPDATA: 'R', ProgramFiles: 'P' }, 'H')
    expect(folders).toContain(path.join('L', 'cursor-agent'))
    expect(folders).toContain(path.join('L', 'agy', 'bin'))
    expect(folders).toContain(path.join('R', 'npm'))
    expect(folders).toContain(path.join('H', '.grok', 'bin'))
  })

  it('adds new folders at the end, once, whatever the case and the last backslash', () => {
    const now = 'C:\\Windows;C:\\Users\\a\\Bin\\'
    expect(withFolders(now, ['c:\\users\\A\\bin', 'C:\\New', 'C:\\new\\', ' '], 'win32')).toBe(`${now};C:\\New`)
    expect(withFolders('/a:/b', ['/b', '/B', '/c'], 'linux')).toBe('/a:/b:/B:/c')
  })
})

const end = async (found: string | undefined) => {
  h.found = found
  try {
    await installTool('gemini')
    await vi.advanceTimersByTimeAsync(1000)
  } finally {
    vi.useRealTimers()
  }
  expect(h.refreshPath).toHaveBeenCalledOnce()
  return h.emit.mock.calls.find(([name]) => name === 'install:done')?.[1]
}

describe('the end of an install', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    h.emit.mockClear()
    h.refreshPath.mockClear()
  })

  it('reads PATH again and reports the agent it found', async () => {
    expect(await end('/x/gemini')).toEqual({ id: 'gemini', terminalId: 't1', ok: true, code: 0 })
  })

  it('goes on to the sign-in when the person is not signed in', async () => {
    h.signedIn.mockResolvedValueOnce(false)
    expect(await end('/x/gemini')).toMatchObject({ ok: true, next: 'login:gemini' })
  })

  it('does not call an install done when the program is still missing', async () => {
    expect(await end(undefined)).toEqual({ id: 'gemini', terminalId: 't1', ok: false, code: 0, missing: true })
  })
})

describe('windowsShell', () => {
  it('lets Windows PowerShell run local launchers only in a panel that starts a tool', () => {
    expect(windowsShell(undefined, true).args).toEqual(['-NoLogo', '-ExecutionPolicy', 'RemoteSigned'])
    expect(windowsShell(undefined, false).args).toEqual(['-NoLogo'])
    expect(windowsShell('pwsh.exe', true)).toEqual({ file: 'pwsh.exe', args: ['-NoLogo'] })
  })
})
