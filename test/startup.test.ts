/*
 * Tests of the startup order with fakes: the main window is created before the login shell's environment is read,
 * work that needs PATH (restoring panes, a request from the interface that spawns) waits for that one shared promise
 * and so runs with the full PATH, and a login shell that never answers still ends at the 5 s limit. The background
 * services start last, and an app that quits while it starts neither restores panes nor starts them.
 */
import type * as ChildProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { afterReady, startup } from '../src/main/startup'

const h = vi.hoisted(() => ({ shells: [] as unknown[] }))

class SilentShell extends EventEmitter {
  stdout = new EventEmitter()
  killed = false
  kill(): void {
    this.killed = true
    this.emit('close', null)
  }
}

vi.mock('node:child_process', async () => {
  const actual = await vi.importActual<typeof ChildProcess>('node:child_process')
  return {
    ...actual,
    spawn: () => {
      const shell = new SilentShell()
      h.shells.push(shell)
      return shell
    }
  }
})

const SHORT = '/usr/bin:/bin'
const FULL = '/Users/me/.nvm/versions/node/v26/bin:/opt/homebrew/bin:/usr/bin:/bin'
const savedPath = process.env.PATH

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((r) => (resolve = r))
  return { promise, resolve }
}

beforeEach(() => {
  process.env.PATH = SHORT
  h.shells.length = 0
})

afterEach(() => {
  process.env.PATH = savedPath
  vi.useRealTimers()
})

const running = { services: () => undefined, quitting: () => false }

describe('startup order', () => {
  it('starts the background services after the panes are restored', async () => {
    const log: string[] = []
    await startup({
      shellEnv: async () => void log.push('shell'),
      openWindow: () => void log.push('window'),
      withPath: () => void log.push('restore'),
      services: () => void log.push('services'),
      quitting: () => false
    })
    expect(log).toEqual(['shell', 'window', 'restore', 'services'])
  })

  it.each([
    ['the shell environment', ['window']],
    ['the panes', ['window', 'restore']]
  ])('starts nothing more when the app quits during %s', async (step, expected) => {
    const log: string[] = []
    let quitting = false
    await startup({
      shellEnv: async () => {
        if (step === 'the shell environment') quitting = true
      },
      openWindow: () => void log.push('window'),
      withPath: () => {
        log.push('restore')
        quitting = true
      },
      services: () => void log.push('services'),
      quitting: () => quitting
    })
    expect(log).toEqual(expected)
  })

  it('creates the window before the shell environment resolves', async () => {
    const shell = deferred()
    const log: string[] = []
    const ready = startup({
      shellEnv: () => shell.promise.then(() => void log.push('shell')),
      openWindow: () => void log.push('window'),
      withPath: () => void log.push('restore'),
      ...running
    })
    await Promise.resolve()
    expect(log).toEqual(['window'])
    shell.resolve()
    await ready
    expect(log).toEqual(['window', 'shell', 'restore'])
  })

  it('spawns a pane restore requested early only after the shell environment, with the full PATH', async () => {
    const shell = deferred()
    const spawned: string[] = []
    let request: Promise<void> | undefined
    const ready = startup({
      shellEnv: async () => {
        await shell.promise
        process.env.PATH = FULL
      },
      openWindow: (gate) => {
        const createTerminal = afterReady(gate, () => void spawned.push(`pane:${process.env.PATH}`))
        request = createTerminal()
      },
      withPath: () => void spawned.push(`restore:${process.env.PATH}`),
      ...running
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(spawned).toEqual([])
    shell.resolve()
    await ready
    await request
    expect(spawned).toEqual([`restore:${FULL}`, `pane:${FULL}`])
  })

  it('stays ready when reading the shell environment fails', async () => {
    const steps: string[] = []
    await startup({
      shellEnv: () => Promise.reject(new Error('no shell')),
      openWindow: () => void steps.push('window'),
      withPath: () => void steps.push('restore'),
      ...running
    })
    expect(steps).toEqual(['window', 'restore'])
  })

  it('ends at the 5 s limit when the login shell never answers', async () => {
    if (process.platform === 'win32') return
    vi.useFakeTimers()
    vi.resetModules()
    const { loadShellEnv } = await import('../src/main/env')
    const log: string[] = []
    let done = false
    const ready = startup({
      shellEnv: loadShellEnv,
      openWindow: () => void log.push('window'),
      withPath: () => void log.push('restore'),
      ...running
    }).then(() => (done = true))
    expect(log).toEqual(['window'])
    await vi.advanceTimersByTimeAsync(4999)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await ready
    expect(done).toBe(true)
    expect(log).toEqual(['window', 'restore'])
    expect((h.shells[0] as SilentShell).killed).toBe(true)
  })
})
