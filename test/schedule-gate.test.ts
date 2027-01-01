/*
 * Tests of the check script of a schedule: the exit codes, its place in a stored schedule, and the scheduler, which
 * starts the agent only after exit code 0, uses the run up in every case and tells the script which items are new.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gateResult, parseSchedule, type AppSchedule } from '../src/shared/app-schedule'

const files = new Map<string, unknown>()
const notices: string[] = []
vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false }]
  },
  Notification: class {
    constructor({ body }: { body: string }) {
      notices.push(body)
    }
    show(): void {}
  },
  powerMonitor: { on: () => undefined, off: () => undefined }
}))
vi.mock('../src/main/store', () => ({
  readJson: (name: string, fallback: unknown) => (files.has(name) ? structuredClone(files.get(name)) : fallback),
  writeJson: (name: string, value: unknown) => files.set(name, structuredClone(value))
}))
type Options = { cwd: string; env: Record<string, string> }
const run = vi.fn<(file: string, args: string[], opts: Options) => Promise<{ code: number; stdout: string }>>()
vi.mock('../src/main/env', () => ({ run, which: () => 'gh' }))
vi.mock('../src/main/bus', () => ({ emit: () => undefined }))
vi.mock('../src/main/services/network', () => ({ isNetworkSwitchOn: () => false, guard: () => undefined }))
vi.mock('../src/main/services/limit-brake', () => ({ claudeHold: () => undefined }))
vi.mock('../src/main/services/projects', () => ({ getProject: (id: string) => ({ id, path: '/tmp/p' }) }))
vi.mock('../src/main/services/pipelines', () => ({ pipelineRun: async () => undefined, pipelinesList: () => [] }))
const createTerminal = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined)
vi.mock('../src/main/services/pty', () => ({ createTerminal }))
vi.mock('../src/main/services/task-stage', () => ({ runTaskStage: async () => undefined }))
vi.mock('../src/main/services/tasks', () => ({ localTasks: () => [] }))
vi.mock('../src/main/services/ui-language', () => ({ mt: (text: string) => text }))
vi.mock('../src/main/shell', () => ({ shellOf: (command: string) => ['sh', ['-c', command]] }))

const { startAppScheduler, stopAppScheduler } = await import('../src/main/services/app-schedule')

const base = {
  id: 's1',
  enabled: true,
  gate: './has-work.sh',
  trigger: { kind: 'at', at: '2026-01-01T08:00:00.000Z' },
  action: { kind: 'agent', projectId: 'p1', agent: 'claude' }
}
const stored = () => (files.get('schedules') as AppSchedule[])[0]

async function tick(done: () => boolean): Promise<void> {
  startAppScheduler()
  await vi.waitFor(() => expect(done()).toBe(true))
  stopAppScheduler()
}

describe('the check script', () => {
  it('reads the exit code', () => {
    expect([0, 1, 2, 127].map((code) => gateResult(code, false))).toEqual(['work', 'idle', 'failed', 'failed'])
    expect(gateResult(1, true)).toBe('failed')
  })

  it('is kept in a schedule with its last answer, and an answer without a script is dropped', () => {
    const lastGate = { at: '2026-01-01T08:00:00.000Z', result: 'idle' }
    expect(parseSchedule({ ...base, gate: ' x ', lastGate })).toMatchObject({ gate: 'x', lastGate })
    expect(parseSchedule({ ...base, gate: ' ', lastGate })).not.toHaveProperty('lastGate')
    expect(parseSchedule({ ...base, lastGate: { at: 'x', result: 'idle' } })).not.toHaveProperty('lastGate')
  })
})

describe('the scheduler with a check script', () => {
  beforeEach(() => {
    files.clear()
    files.set('schedules', [base])
    notices.length = 0
    run.mockReset()
    createTerminal.mockClear()
  })
  afterEach(() => stopAppScheduler())

  it('starts the agent after exit code 0', async () => {
    run.mockResolvedValue({ code: 0, stdout: '' })
    await tick(() => Boolean(stored()?.lastGate))
    expect(run).toHaveBeenCalledWith('sh', ['-c', './has-work.sh'], expect.objectContaining({ cwd: '/tmp/p' }))
    expect(createTerminal).toHaveBeenCalledTimes(1)
    expect(stored()?.lastGate?.result).toBe('work')
  })

  it('starts nothing without work and does not ask again on the next tick', async () => {
    run.mockResolvedValue({ code: 1, stdout: '' })
    await tick(() => Boolean(stored()?.lastGate))
    startAppScheduler()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(run).toHaveBeenCalledTimes(1)
    expect(createTerminal).not.toHaveBeenCalled()
    expect(stored()?.lastGate?.result).toBe('idle')
    expect(notices).toEqual([])
  })

  it('says that a broken script did not work', async () => {
    run.mockResolvedValue({ code: 127, stdout: '' })
    await tick(() => Boolean(stored()?.lastGate))
    expect(createTerminal).not.toHaveBeenCalled()
    expect(notices).toEqual(['./has-work.sh: skrypt sprawdzający nie zadziałał'])
  })

  it('starts nothing when the schedule was paused while the script ran', async () => {
    run.mockImplementation(async () => {
      files.set('schedules', [{ ...base, enabled: false, lastRunAt: stored()?.lastRunAt }])
      return { code: 0, stdout: '' }
    })
    await tick(() => Boolean(stored()?.lastGate))
    expect(createTerminal).not.toHaveBeenCalled()
    expect(stored()?.enabled).toBe(false)
  })

  it('gives the numbers of the new issues to the script and marks them as seen', async () => {
    files.set('schedules', [{ ...base, trigger: { kind: 'new-issue' }, seenIds: ['1'] }])
    run.mockImplementation(async (file) =>
      file === 'gh'
        ? { code: 0, stdout: JSON.stringify([{ number: 1 }, { number: 2 }, { number: 3 }]) }
        : { code: 1, stdout: '' }
    )
    await tick(() => Boolean(stored()?.lastGate))
    expect(run.mock.calls.find(([file]) => file === 'sh')?.[2].env).toEqual({ SKRIBLY_NEW_ITEMS: '2 3' })
    expect(createTerminal).not.toHaveBeenCalled()
    expect(stored()?.seenIds).toEqual(['2', '3', '1'])
  })
})
