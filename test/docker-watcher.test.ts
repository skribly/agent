/*
 * Tests of the Docker watcher's schedule with a fake `docker` command: while the `docker events` stream is alive no
 * interval runs `docker ps` (the light-app budget allows no polling while the window is hidden), the container list
 * is refreshed when the stream reports a lifecycle event while a window is visible (with every window hidden it is
 * refreshed once a window shows again), crash and out-of-memory alerts still arrive with no window shown, a broken
 * stream starts the 15 s fallback interval and a restored stream stops it again. An app that quits while it starts, or
 * while the first `docker ps` runs, is not left with a stream.
 */
import type * as ChildProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as DockerService from '../src/main/services/docker'

class FakeStream extends EventEmitter {
  exitCode: number | null = null
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  kill(): void {
    this.end(null)
  }
  end(code: number | null = 1): void {
    if (this.exitCode !== null) return
    this.exitCode = code ?? 143
    this.emit('close', code)
  }
  send(event: Record<string, unknown>): void {
    this.stdout.emit('data', Buffer.from(JSON.stringify(event) + '\n'))
  }
}

class FakeWindow extends EventEmitter {
  visible = true
  isDestroyed = () => false
  isVisible = () => this.visible
  isMinimized = () => false
  isFocused = () => false
}

const h = vi.hoisted(() => ({
  windows: [] as unknown[],
  appEvents: new Map<string, (...args: unknown[]) => void>(),
  streams: [] as unknown[],
  failStreams: false,
  runs: [] as string[][],
  emitted: [] as { name: string; payload: unknown }[],
  settings: { docker: { enabled: true, notifyOn: ['crash', 'oom', 'unhealthy', 'restart-loop'] } }
}))

vi.mock('electron', async () => {
  const stub = await import('./helpers/electron')
  const app = {
    ...stub.app,
    on: (name: string, listener: (...args: unknown[]) => void) => h.appEvents.set(name, listener)
  }
  const BrowserWindow = { ...stub.BrowserWindow, getAllWindows: () => h.windows }
  return { ...stub, app, BrowserWindow, default: { ...stub.default, app, BrowserWindow } }
})
vi.mock('node:child_process', async () => {
  const actual = await vi.importActual<typeof ChildProcess>('node:child_process')
  return {
    ...actual,
    spawn: (_file: string, args: string[]) => {
      if (!args.includes('events')) throw new Error(`unexpected spawn: ${args.join(' ')}`)
      const stream = new FakeStream()
      h.streams.push(stream)
      if (h.failStreams) void Promise.resolve().then(() => stream.end(1))
      return stream
    }
  }
})
vi.mock('../src/main/env', () => ({
  which: (name: string) => (name === 'docker' ? '/fake/bin/docker' : undefined),
  run: async (_file: string, args: string[]) => {
    h.runs.push(args)
    return { code: 0, stdout: '', stderr: '' }
  }
}))
vi.mock('../src/main/store', () => ({ readJson: <T>(_n: string, fallback: T) => fallback, writeJson: () => undefined }))
vi.mock('../src/main/bus', () => ({
  emit: (name: string, payload: unknown) => h.emitted.push({ name, payload })
}))
vi.mock('../src/main/services/settings', () => ({
  DEFAULT_SETTINGS: { docker: { enabled: true, notifyOn: [] } },
  getSettings: () => ({ ...h.settings, notifications: true, quiet: { sound: false }, defaultAgent: 'claude' })
}))
vi.mock('../src/main/services/projects', () => ({ getProject: () => ({ path: '/' }), listProjects: () => [] }))
vi.mock('../src/main/services/pty', () => ({ createTerminal: () => undefined, quote: (s: string) => s }))
vi.mock('../src/main/services/network', () => ({ guard: () => undefined }))
vi.mock('../src/main/services/ui-language', () => ({ mt: (s: string) => s }))

let docker: typeof DockerService

const psCalls = () => h.runs.filter((a) => a[0] === 'ps').length
const stream = (i = -1) => h.streams.at(i) as FakeStream
const alerts = () => h.emitted.filter((e) => e.name === 'docker:alert').map((e) => (e.payload as { kind: string }).kind)
const event = (action: string, extra: Record<string, string> = {}) => ({
  Type: 'container',
  Action: action,
  Actor: { ID: 'abc123def4567890', Attributes: { name: 'web', ...extra } },
  timeNano: Date.now() * 1e6
})

async function started(): Promise<void> {
  docker.startDockerWatcher()
  await vi.advanceTimersByTimeAsync(0)
  await vi.advanceTimersByTimeAsync(2500)
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  h.streams.length = 0
  h.runs.length = 0
  h.emitted.length = 0
  h.failStreams = false
  h.windows.length = 0
  h.windows.push(new FakeWindow())
  h.appEvents.clear()
  h.settings.docker.enabled = true
  docker = await import('../src/main/services/docker')
})

afterEach(() => {
  docker.stopDockerWatcher()
  vi.useRealTimers()
})

describe('Docker watcher schedule', () => {
  it('runs docker ps once at start and never again while the events stream is alive', async () => {
    await started()
    expect(psCalls()).toBe(1)
    expect(h.streams).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(psCalls()).toBe(1)
  })

  it('refreshes the container list from a lifecycle event on the stream', async () => {
    await started()
    stream().send(event('start'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(psCalls()).toBe(2)
  })

  it('refreshes after a lifecycle event only once a window is visible again', async () => {
    await started()
    const win = h.windows[0] as FakeWindow
    win.visible = false
    stream().send(event('start'))
    stream().send(event('die', { exitCode: '0' }))
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(psCalls()).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    win.visible = true
    win.emit('show')
    await vi.advanceTimersByTimeAsync(0)
    expect(psCalls()).toBe(2)
    win.emit('focus')
    await vi.advanceTimersByTimeAsync(0)
    expect(psCalls()).toBe(2)
  })

  it('watches a window created after the watcher started', async () => {
    h.windows.length = 0
    await started()
    stream().send(event('start'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(psCalls()).toBe(1)
    const late = new FakeWindow()
    h.windows.push(late)
    h.appEvents.get('browser-window-created')?.({}, late)
    late.emit('show')
    await vi.advanceTimersByTimeAsync(0)
    expect(psCalls()).toBe(2)
  })

  it('raises crash and out-of-memory alerts from the stream with no window shown', async () => {
    await started()
    ;(h.windows[0] as FakeWindow).visible = false
    stream().send(event('die', { exitCode: '1' }))
    stream().send({ ...event('oom'), Actor: { ID: 'fff000111222333', Attributes: { name: 'db' } } })
    await vi.advanceTimersByTimeAsync(0)
    expect(alerts()).toEqual(['crash', 'oom'])
  })

  it('starts the fallback interval when the stream breaks and stops it when the stream is back', async () => {
    await started()
    h.failStreams = true
    stream().end(1)
    const broken = psCalls()
    await vi.advanceTimersByTimeAsync(31_000)
    expect(psCalls()).toBeGreaterThanOrEqual(broken + 2)
    h.failStreams = false
    await vi.advanceTimersByTimeAsync(62_500)
    expect(stream().exitCode).toBeNull()
    const restored = psCalls()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(psCalls()).toBe(restored)
  })

  it('starts nothing once the app is quitting, not even when the start comes after the stop', async () => {
    const { endChildren } = await import('../src/main/children')
    endChildren()
    docker.stopDockerWatcher()
    await started()
    docker.dockerSettingsChanged()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(psCalls()).toBe(0)
    expect(h.streams).toHaveLength(0)
  })

  it('opens no stream when the app quits while the first docker ps runs', async () => {
    const { endChildren } = await import('../src/main/children')
    docker.startDockerWatcher()
    endChildren()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(psCalls()).toBe(1)
    expect(h.streams).toHaveLength(0)
  })

  it('ends an open stream when the app quits and does not open it again', async () => {
    const { endChildren } = await import('../src/main/children')
    await started()
    endChildren()
    expect(stream().exitCode).not.toBeNull()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(h.streams).toHaveLength(1)
  })

  it('runs no interval while monitoring is switched off', async () => {
    h.settings.docker.enabled = false
    await started()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(psCalls()).toBe(0)
    expect(h.streams).toHaveLength(0)
  })
})
