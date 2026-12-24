/*
 * Tests of sessions in windows of their own, with fake windows: one window per session, brought forward when it is
 * asked for again, forgotten when it closes, closed with its session and all together with the main window. Also the diff
 * of one changed file of a session, read in a throwaway git repository whose session works in a subfolder.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Windows from '../src/main/session-windows'
import { terminalDiff } from '../src/main/services/pane-changes'

const emit = vi.hoisted(() => vi.fn<(name: string, payload: unknown) => void>())
const cwd = vi.hoisted(() => ({ dir: '' }))
vi.mock('../src/main/bus', () => ({ emit }))
vi.mock('../src/main/services/pty', () => ({
  getTerminal: (id: string) => (id === 'gone' ? undefined : { id, cwd: cwd.dir })
}))

class FakeWindow implements Windows.SessionWindow {
  calls: string[] = []
  minimized = false
  destroyed = false
  private closed: Array<() => void> = []
  isDestroyed = () => this.destroyed
  isMinimized = () => this.minimized
  isFocused = () => false
  restore = () => void this.calls.push('restore')
  show = () => void this.calls.push('show')
  focus = () => void this.calls.push('focus')
  on = (_event: 'closed', listener: () => void) => this.closed.push(listener)
  close = () => {
    this.destroyed = true
    this.closed.forEach((listener) => listener())
  }
}

let made: FakeWindow[] = []
let windows: typeof Windows

beforeEach(async () => {
  emit.mockClear()
  made = []
  vi.resetModules()
  windows = await import('../src/main/session-windows')
  windows.setSessionWindowHost(() => {
    const win = new FakeWindow()
    made.push(win)
    return win
  })
})

describe('session windows', () => {
  it('opens one window for a session and brings it forward the second time', () => {
    windows.openSessionWindow('a')
    expect(emit).toHaveBeenLastCalledWith('session:windows', ['a'])
    made[0].minimized = true
    windows.openSessionWindow('a')
    expect(made).toHaveLength(1)
    expect(made[0].calls).toEqual(['restore', 'show', 'focus'])
  })

  it('gives the session back when its window closes', () => {
    windows.openSessionWindow('a')
    windows.openSessionWindow('b')
    made[0].close()
    expect(emit).toHaveBeenLastCalledWith('session:windows', ['b'])
    expect(windows.sessionWindow('a')).toBeUndefined()
    windows.closeSessionWindow('missing')
    windows.closeSessionWindows()
    expect(windows.sessionWindows()).toEqual([])
    expect(made.every((w) => w.destroyed)).toBe(true)
  })
})

describe('terminalDiff', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'session-diff-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      stdio: 'ignore'
    })
  fs.mkdirSync(path.join(repo, 'sub'))
  fs.writeFileSync(path.join(repo, 'sub/a.ts'), 'one\n')
  git('init', '-q')
  git('add', '.')
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'init')
  fs.writeFileSync(path.join(repo, 'sub/a.ts'), 'two\n')
  git('add', '.')
  fs.writeFileSync(path.join(repo, 'sub/a.ts'), 'three\n')
  afterAll(() => fs.rmSync(repo, { recursive: true, force: true }))

  it('compares the folder with HEAD, not with the index', async () => {
    cwd.dir = repo
    expect(await terminalDiff('a', 'sub/a.ts')).toMatchObject({ original: 'one\n', modified: 'three\n' })
  })

  it('works for a session in a subfolder and refuses other paths', async () => {
    cwd.dir = path.join(repo, 'sub')
    expect(await terminalDiff('a', 'sub/a.ts')).toMatchObject({ original: 'one\n', modified: 'three\n' })
    await expect(terminalDiff('a', '../../etc/passwd')).rejects.toThrow('wśród zmian')
    await expect(terminalDiff('gone', 'sub/a.ts')).rejects.toThrow('zamknięty')
  })
})
