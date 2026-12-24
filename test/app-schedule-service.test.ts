/*
 * Tests of the schedule service in the main process with its neighbours faked: an event schedule records its
 * baseline on the first readable list of issues (also an empty one) and fires on the first issue that appears
 * later, while a tick whose list cannot be read (gh fails or answers something unreadable) leaves the baseline alone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const files = new Map<string, unknown>()
vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false }]
  },
  Notification: class {
    show(): void {}
  },
  powerMonitor: { on: () => undefined, off: () => undefined }
}))
vi.mock('../src/main/store', () => ({
  readJson: (name: string, fallback: unknown) => (files.has(name) ? structuredClone(files.get(name)) : fallback),
  writeJson: (name: string, value: unknown) => files.set(name, structuredClone(value))
}))
const run = vi.fn<() => Promise<{ code: number; stdout: string; stderr: string }>>()
vi.mock('../src/main/env', () => ({ run, which: () => '/usr/bin/gh' }))
vi.mock('../src/main/bus', () => ({ emit: () => undefined }))
vi.mock('../src/main/services/network', () => ({ isNetworkSwitchOn: () => false, guard: () => undefined }))
vi.mock('../src/main/services/gh-account', () => ({ ghRun: () => run() }))
vi.mock('../src/main/services/projects', () => ({ getProject: (id: string) => ({ id, path: '/tmp/p' }) }))
vi.mock('../src/main/services/pipelines', () => ({
  pipelineRun: vi.fn<() => Promise<void>>(),
  pipelinesList: () => []
}))
const createTerminal = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined)
vi.mock('../src/main/services/pty', () => ({ createTerminal }))
vi.mock('../src/main/services/task-stage', () => ({ runTaskStage: vi.fn<() => Promise<void>>() }))
vi.mock('../src/main/services/tasks', () => ({ localTasks: () => [] }))
vi.mock('../src/main/services/ui-language', () => ({ mt: (text: string) => text }))

const { startAppScheduler, stopAppScheduler } = await import('../src/main/services/app-schedule')

const issues = (...numbers: number[]) => ({
  code: 0,
  stdout: JSON.stringify(numbers.map((n) => ({ number: n, title: `Issue ${n}` }))),
  stderr: ''
})
const schedule = {
  id: 's1',
  enabled: true,
  trigger: { kind: 'new-issue' },
  action: { kind: 'agent', projectId: 'p1', agent: 'claude', prompt: 'Look at the new issue' }
}
const stored = () => (files.get('schedules') as Array<{ seenIds?: string[]; lastRunAt?: string }>)[0]

async function tick(answer: { code: number; stdout: string; stderr: string }): Promise<void> {
  run.mockResolvedValueOnce(answer)
  const before = run.mock.calls.length
  startAppScheduler()
  await vi.waitFor(() => expect(run.mock.calls.length).toBe(before + 1))
  await vi.waitFor(() => expect(files.has('schedules')).toBe(true))
  await new Promise((resolve) => setTimeout(resolve, 10))
  stopAppScheduler()
}

beforeEach(() => {
  files.clear()
  files.set('schedules', [schedule])
  run.mockReset()
  createTerminal.mockClear()
})
afterEach(() => stopAppScheduler())

describe('an event schedule', () => {
  it('fires on the first issue of a repository that had none', async () => {
    await tick(issues())
    expect(stored()?.seenIds).toEqual([])
    expect(createTerminal).not.toHaveBeenCalled()
    await tick(issues(1))
    expect(createTerminal).toHaveBeenCalledTimes(1)
    expect(stored()?.seenIds).toEqual(['1'])
    expect(stored()?.lastRunAt).toBeDefined()
  })

  it('records the existing issues first and fires only on a new one', async () => {
    await tick(issues(1, 2))
    expect(createTerminal).not.toHaveBeenCalled()
    await tick(issues(1, 2))
    expect(createTerminal).not.toHaveBeenCalled()
    await tick(issues(1, 2, 3))
    expect(createTerminal).toHaveBeenCalledTimes(1)
  })

  it('keeps no baseline from a list it could not read, so older issues are not taken for news', async () => {
    await tick({ code: 1, stdout: '', stderr: 'gh: not logged in' })
    expect(stored()?.seenIds).toBeUndefined()
    await tick({ code: 0, stdout: 'not json', stderr: '' })
    expect(stored()?.seenIds).toBeUndefined()
    await tick(issues(4, 5))
    expect(createTerminal).not.toHaveBeenCalled()
    expect(stored()?.seenIds).toEqual(['4', '5'])
  })
})
