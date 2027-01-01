/*
 * Tests of app schedules under the limit brake: a due Claude schedule is not used up while held (lastRunAt, seenIds
 * and gate stay untouched), carries its hold reason, fires once when the hold ends (including event schedules whose
 * new items must not be lost), non-Claude schedules fire immediately, lifting fires only that schedule (lifting a
 * pipeline run as a whole), an event schedule lifted while a tick lists new items is not re-held, and lifting an event
 * schedule with no fresh items left does nothing and returns false.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppSchedule, LimitHold, Pipeline } from '@shared/types'

const files = new Map<string, unknown>()
let currentHold: LimitHold | undefined
let pipelines: Pipeline[] = []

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
type RunResult = Promise<{ code: number; stdout: string; stderr: string }>
const run = vi.fn<(file: string, args: string[], opts?: unknown) => RunResult>()
vi.mock('../src/main/env', () => ({ run, which: () => '/usr/bin/gh' }))
vi.mock('../src/main/shell', () => ({ shellOf: (command: string) => ['sh', ['-c', command]] }))
vi.mock('../src/main/bus', () => ({ emit: () => undefined }))
vi.mock('../src/main/services/network', () => ({ isNetworkSwitchOn: () => false, guard: () => undefined }))
vi.mock('../src/main/services/gh-account', () => ({ ghRun: (file: string, args: string[]) => run(file, args) }))
vi.mock('../src/main/services/projects', () => ({ getProject: (id: string) => ({ id, path: '/tmp/p' }) }))
const pipelineRun = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined)
vi.mock('../src/main/services/pipelines', () => ({
  pipelineRun,
  pipelinesList: () => pipelines
}))
const createTerminal = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined)
vi.mock('../src/main/services/pty', () => ({ createTerminal }))
const runTaskStage = vi.fn<(...args: unknown[]) => Promise<void>>(async () => undefined)
vi.mock('../src/main/services/task-stage', () => ({ runTaskStage }))
vi.mock('../src/main/services/tasks', () => ({ localTasks: () => [] }))
vi.mock('../src/main/services/ui-language', () => ({ mt: (text: string) => text }))
vi.mock('../src/main/services/limit-brake', () => ({
  claudeHold: (agent = 'claude') => (agent === 'claude' && currentHold ? { ...currentHold } : undefined)
}))

const { liftSchedule, scheduleList, startAppScheduler, stopAppScheduler } =
  await import('../src/main/services/app-schedule')

const hold: LimitHold = { window: 'five_hour', minutes: 300, usedPercent: 86, resetsAt: Date.now() + 3_600_000 }
const stored = () => (files.get('schedules') as AppSchedule[]) ?? []

const issues = (...numbers: number[]) => ({
  code: 0,
  stdout: JSON.stringify(numbers.map((n) => ({ number: n, title: `Issue ${n}` }))),
  stderr: ''
})

async function tickOnce(): Promise<void> {
  startAppScheduler()
  await new Promise((resolve) => setTimeout(resolve, 25))
  stopAppScheduler()
}

beforeEach(() => {
  files.clear()
  currentHold = undefined
  pipelines = [
    {
      id: 'pl-claude',
      name: 'Claude first',
      description: '',
      steps: [{ id: 's1', agent: 'claude', role: 'Plan', prompt: 'p', stage: 1, allowEdits: false }]
    },
    {
      id: 'pl-codex',
      name: 'Codex first',
      description: '',
      steps: [
        { id: 's1', agent: 'codex', role: 'Fix', prompt: 'p', stage: 1, allowEdits: true },
        { id: 's2', agent: 'claude', role: 'Review', prompt: 'p', stage: 2, allowEdits: false }
      ]
    }
  ]
  run.mockReset()
  createTerminal.mockClear()
  runTaskStage.mockClear()
  pipelineRun.mockClear()
})

afterEach(() => stopAppScheduler())

describe('app schedules with limit brake', () => {
  it('holds a due Claude schedule without using it up or running its gate, then fires once', async () => {
    currentHold = hold
    files.set('schedules', [
      {
        id: 's1',
        enabled: true,
        gate: './check.sh',
        trigger: { kind: 'at', at: '2026-01-01T08:00:00.000Z' },
        action: { kind: 'agent', projectId: 'p1', agent: 'claude', prompt: 'Go' }
      }
    ])
    await tickOnce()
    expect(createTerminal).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
    expect(stored()[0]?.lastRunAt).toBeUndefined()
    expect(stored()[0]?.lastGate).toBeUndefined()
    expect(scheduleList()[0]?.hold).toEqual(hold)

    currentHold = undefined
    run.mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' })
    await tickOnce()
    expect(run).toHaveBeenCalledTimes(1)
    expect(createTerminal).toHaveBeenCalledTimes(1)
    expect(stored()[0]?.lastRunAt).toBeDefined()
    expect(scheduleList()[0]?.hold).toBeUndefined()

    await tickOnce()
    expect(createTerminal).toHaveBeenCalledTimes(1)
  })

  it('does not lose a new-issue event while held and fires it once when the hold ends', async () => {
    files.set('schedules', [
      {
        id: 'ev1',
        enabled: true,
        trigger: { kind: 'new-issue' },
        action: { kind: 'task-stage', projectId: 'p1', taskKey: 'T-1', stage: 'review', agent: 'claude' }
      }
    ])
    run.mockResolvedValueOnce(issues(1))
    await tickOnce()
    expect(stored()[0]?.seenIds).toEqual(['1'])

    currentHold = hold
    run.mockResolvedValueOnce(issues(1, 2))
    await tickOnce()
    expect(runTaskStage).not.toHaveBeenCalled()
    expect(stored()[0]?.seenIds).toEqual(['1'])
    expect(stored()[0]?.lastRunAt).toBeUndefined()
    expect(scheduleList()[0]?.hold).toEqual(hold)

    currentHold = undefined
    run.mockResolvedValueOnce(issues(1))
    await tickOnce()
    expect(runTaskStage).toHaveBeenCalledTimes(1)
    expect(stored()[0]?.seenIds).toEqual(['2', '1'])
    expect(scheduleList()[0]?.hold).toBeUndefined()

    run.mockResolvedValueOnce(issues(1, 2))
    await tickOnce()
    expect(runTaskStage).toHaveBeenCalledTimes(1)
  })

  it('lets non-Claude actions start immediately while the brake holds', async () => {
    currentHold = hold
    files.set('schedules', [
      {
        id: 'cx',
        enabled: true,
        trigger: { kind: 'at', at: '2026-01-01T08:00:00.000Z' },
        action: { kind: 'agent', projectId: 'p1', agent: 'codex', prompt: 'Go' }
      },
      {
        id: 'pl',
        enabled: true,
        trigger: { kind: 'at', at: '2026-01-01T08:00:00.000Z' },
        action: { kind: 'pipeline', projectId: 'p1', pipelineId: 'pl-codex', goal: 'Fix' }
      }
    ])
    await tickOnce()
    expect(createTerminal).toHaveBeenCalledTimes(1)
    expect(pipelineRun).toHaveBeenCalledWith({ pipelineId: 'pl-codex', projectId: 'p1', goal: 'Fix' }, 'scheduled')
  })

  it('lifts only the requested held schedule and lifts a pipeline run as a whole', async () => {
    currentHold = hold
    files.set('schedules', [
      {
        id: 's1',
        enabled: true,
        trigger: { kind: 'at', at: '2026-01-01T08:00:00.000Z' },
        action: { kind: 'pipeline', projectId: 'p1', pipelineId: 'pl-claude', goal: 'Ship' }
      },
      {
        id: 's2',
        enabled: true,
        trigger: { kind: 'at', at: '2026-01-01T08:00:00.000Z' },
        action: { kind: 'agent', projectId: 'p1', agent: 'claude', prompt: 'Wait' }
      }
    ])
    await tickOnce()
    expect(scheduleList().map((s) => Boolean(s.hold))).toEqual([true, true])

    expect(await liftSchedule('s1')).toBe(true)
    expect(await liftSchedule('s1')).toBe(false)
    expect(pipelineRun).toHaveBeenCalledTimes(1)
    expect(pipelineRun).toHaveBeenCalledWith({ pipelineId: 'pl-claude', projectId: 'p1', goal: 'Ship' }, 'lifted')
    expect(createTerminal).not.toHaveBeenCalled()
    expect(scheduleList().find((s) => s.id === 's1')?.hold).toBeUndefined()
    expect(scheduleList().find((s) => s.id === 's2')?.hold).toEqual(hold)
  })

  it('does not re-hold an event schedule lifted while listing new items', async () => {
    currentHold = hold
    files.set('schedules', [
      {
        id: 'ev-race',
        enabled: true,
        seenIds: ['1'],
        trigger: { kind: 'new-issue' },
        action: { kind: 'task-stage', projectId: 'p1', taskKey: 'T-1', stage: 'review', agent: 'claude' }
      }
    ])
    run.mockResolvedValueOnce(issues(1, 2))
    await tickOnce()
    expect(scheduleList()[0]?.hold).toEqual(hold)
    expect(runTaskStage).not.toHaveBeenCalled()

    let resolveList: ((value: { code: number; stdout: string; stderr: string }) => void) | undefined
    const pending = new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
      resolveList = resolve
    })
    run.mockReturnValueOnce(pending)
    startAppScheduler()
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(await liftSchedule('ev-race')).toBe(true)
    expect(runTaskStage).toHaveBeenCalledTimes(1)
    expect(stored()[0]?.seenIds).toEqual(['2', '1'])

    resolveList?.(issues(1, 2))
    await new Promise((resolve) => setTimeout(resolve, 25))
    stopAppScheduler()

    expect(scheduleList()[0]?.hold).toBeUndefined()
    expect(stored()[0]?.seenIds).toEqual(['2', '1'])
    expect(await liftSchedule('ev-race')).toBe(false)
    expect(runTaskStage).toHaveBeenCalledTimes(1)
  })

  it('does nothing and returns false when lifting an event schedule with no fresh items left', async () => {
    currentHold = hold
    files.set('schedules', [
      {
        id: 'ev-stale',
        enabled: true,
        seenIds: ['1'],
        trigger: { kind: 'new-issue' },
        action: { kind: 'task-stage', projectId: 'p1', taskKey: 'T-1', stage: 'review', agent: 'claude' }
      }
    ])
    run.mockResolvedValueOnce(issues(1, 2))
    await tickOnce()
    expect(scheduleList()[0]?.hold).toEqual(hold)

    files.set('schedules', [
      {
        id: 'ev-stale',
        enabled: true,
        seenIds: ['2', '1'],
        trigger: { kind: 'new-issue' },
        action: { kind: 'task-stage', projectId: 'p1', taskKey: 'T-1', stage: 'review', agent: 'claude' }
      }
    ])

    expect(await liftSchedule('ev-stale')).toBe(false)
    expect(runTaskStage).not.toHaveBeenCalled()
    expect(stored()[0]?.lastRunAt).toBeUndefined()
    expect(scheduleList()[0]?.hold).toBeUndefined()
  })
})
