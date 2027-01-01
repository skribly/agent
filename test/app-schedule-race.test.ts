/*
 * Tests that a scheduler tick does not overwrite the schedules list with the copy it read before an action ran: a
 * schedule saved while the action was running stays, one removed meanwhile stays removed, and the schedule that
 * fired has recorded its run already when the action starts, so an app closed during it does not run it twice.
 */
import { describe, expect, it, vi } from 'vitest'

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
vi.mock('../src/main/env', () => ({
  run: vi.fn<() => Promise<{ code: number; stdout: string; stderr: string }>>(),
  which: () => undefined
}))
const ran: string[] = []
vi.mock('../src/main/bus', () => ({
  emit: (name: string, value: { id: string }) => void (name === 'schedule:run' && ran.push(value.id))
}))
vi.mock('../src/main/services/network', () => ({ isNetworkSwitchOn: () => false, guard: () => undefined }))
vi.mock('../src/main/services/limit-brake', () => ({ claudeHold: () => undefined }))
vi.mock('../src/main/services/projects', () => ({ getProject: (id: string) => ({ id, path: '/tmp/p' }) }))
vi.mock('../src/main/services/pipelines', () => ({
  pipelineRun: vi.fn<() => Promise<void>>(),
  pipelinesList: () => []
}))
let release: () => void = () => undefined
const createTerminal = vi.fn<(...args: unknown[]) => Promise<void>>(
  () =>
    new Promise<void>((resolve) => {
      release = resolve
    })
)
vi.mock('../src/main/services/pty', () => ({ createTerminal }))
vi.mock('../src/main/services/task-stage', () => ({ runTaskStage: vi.fn<() => Promise<void>>() }))
vi.mock('../src/main/services/tasks', () => ({ localTasks: () => [] }))
vi.mock('../src/main/services/ui-language', () => ({ mt: (text: string) => text }))

const { scheduleRemove, scheduleSave, startAppScheduler, stopAppScheduler } =
  await import('../src/main/services/app-schedule')

const agentAction = { kind: 'agent', projectId: 'p1', agent: 'claude', prompt: 'Run the checks' }

describe('a scheduler tick', () => {
  it('keeps the schedules saved or removed while its action ran', async () => {
    files.set('schedules', [
      { id: 'due', enabled: true, trigger: { kind: 'at', at: '2026-01-01T08:00:00.000Z' }, action: agentAction },
      { id: 'old', enabled: true, trigger: { kind: 'daily', time: '23:59' }, action: agentAction }
    ])
    startAppScheduler()
    await vi.waitFor(() => expect(createTerminal).toHaveBeenCalledTimes(1))
    expect((files.get('schedules') as Array<{ lastRunAt?: string }>)[0]?.lastRunAt).toBeDefined()
    scheduleSave({ id: 'added', enabled: true, trigger: { kind: 'new-issue' }, action: agentAction })
    scheduleRemove('old')
    release()
    await vi.waitFor(() => expect(ran).toEqual(['due']))
    await new Promise((resolve) => setTimeout(resolve, 10))
    stopAppScheduler()
    const ids = (files.get('schedules') as Array<{ id: string }>).map((item) => item.id)
    expect(ids).toEqual(['due', 'added'])
  })
})
