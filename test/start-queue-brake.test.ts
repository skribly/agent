/*
 * Tests of the background start queue under the limit brake: held Claude jobs stay waiting with their hold while Codex
 * jobs behind them still start, the reset timer re-checks at reset (including delays above 2^31-1 ms) and clears when
 * unneeded, settings changes and title-bar limit reads wake the queue, and lifting starts only the chosen job.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LimitHold, QueueJob, QueueState } from '@shared/types'

type Deferred = { resolve: (id: string) => void; reject: (error: Error) => void }
const pending: Deferred[] = []
const started = (): Promise<{ id: string }> =>
  new Promise((resolve, reject) => pending.push({ resolve: (id) => resolve({ id }), reject }))

const emit = vi.fn<(event: string, state: QueueState) => void>()
const freshTaskSession = vi.fn<(job: QueueJob) => Promise<{ id: string }>>()
const historyResumeTask = vi.fn<(agent: string, sessionId: string, key: string) => Promise<{ id: string }>>()
const runTaskStage = vi.fn<(opts: Record<string, unknown>) => Promise<{ terminal: { id: string } }>>()
const get = vi.fn<(key: string) => Promise<{ key: string }>>()

let limit = 2
let brakeEnabled = true
let currentHold: LimitHold | undefined
const triggerListeners = new Set<() => void>()

vi.mock('../src/main/bus', () => ({ emit }))
vi.mock('../src/main/services/settings', () => ({
  getSettings: () => ({ startQueueLimit: limit, cost: { brake: brakeEnabled } })
}))
vi.mock('../src/main/services/limit-brake', () => ({
  claudeHold: (agent = 'claude') => {
    if (agent !== 'claude' || !brakeEnabled) return undefined
    if (!currentHold) return undefined
    if (currentHold.resetsAt !== undefined && currentHold.resetsAt <= Date.now()) return undefined
    return { ...currentHold }
  },
  onBrakeTrigger: (listener: () => void) => {
    triggerListeners.add(listener)
    return () => triggerListeners.delete(listener)
  }
}))
vi.mock('../src/main/services/task-stage', () => ({ runTaskStage }))
vi.mock('../src/main/services/trackers', () => ({ client: async () => ({ get }) }))
vi.mock('../src/main/services/recent-work', () => ({ freshTaskSession }))
vi.mock('../src/main/services/session-history', () => ({ historyResumeTask }))

const job = (key: string, agent: 'claude' | 'codex'): QueueJob => ({
  kind: 'resume',
  projectId: 'p',
  key,
  agent,
  mode: 'fresh'
})

async function load() {
  vi.resetModules()
  triggerListeners.clear()
  return import('../src/main/services/start-queue')
}

beforeEach(() => {
  vi.clearAllMocks()
  pending.length = 0
  limit = 2
  brakeEnabled = true
  currentHold = undefined
  freshTaskSession.mockImplementation(started)
  historyResumeTask.mockImplementation(started)
  get.mockImplementation(async (key) => ({ key }))
  runTaskStage.mockImplementation(async () => ({ terminal: await started() }))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('start queue with limit brake', () => {
  it('lets a Codex job pass a held Claude job and keeps the hold on the Claude item', async () => {
    const resetsAt = Date.now() + 60_000
    currentHold = { window: 'five_hour', minutes: 300, usedPercent: 84, resetsAt }
    const q = await load()
    const state = q.addToQueue([job('CL-1', 'claude'), job('CX-1', 'codex')])
    expect(state.items[0]).toMatchObject({ status: 'waiting', hold: currentHold })
    expect(state.items[1]).toMatchObject({ status: 'starting' })
    expect(state.items[1]?.hold).toBeUndefined()
    expect(freshTaskSession).toHaveBeenCalledTimes(1)
    expect(freshTaskSession).toHaveBeenCalledWith(job('CX-1', 'codex'))
    q.clearQueue()
  })

  it('starts held Claude jobs immediately when the brake setting is off or toggled off', async () => {
    const resetsAt = Date.now() + 60_000
    currentHold = { window: 'five_hour', minutes: 300, usedPercent: 90, resetsAt }
    const q = await load()
    q.addToQueue([job('CL-1', 'claude')])
    expect(q.queueState().items[0]?.status).toBe('waiting')
    expect(freshTaskSession).not.toHaveBeenCalled()

    brakeEnabled = false
    for (const listener of triggerListeners) listener()
    expect(q.queueState().items[0]?.status).toBe('starting')
    expect(q.queueState().items[0]?.hold).toBeUndefined()
    expect(freshTaskSession).toHaveBeenCalledTimes(1)
    q.clearQueue()
  })

  it('lifts only the requested item and forgets the lift once it starts', async () => {
    const resetsAt = Date.now() + 60_000
    currentHold = { window: 'five_hour', minutes: 300, usedPercent: 88, resetsAt }
    const q = await load()
    const state = q.addToQueue([job('CL-1', 'claude'), job('CL-2', 'claude')])
    const firstId = state.items[0]?.id ?? ''
    const secondId = state.items[1]?.id ?? ''
    expect(q.liftQueueItem(firstId)).toBe(true)
    expect(q.liftQueueItem(firstId)).toBe(false)
    const after = q.queueState().items
    expect(after.find((i) => i.id === firstId)?.status).toBe('starting')
    expect(after.find((i) => i.id === firstId)?.hold).toBeUndefined()
    expect(after.find((i) => i.id === secondId)).toMatchObject({ status: 'waiting', hold: currentHold })
    expect(freshTaskSession).toHaveBeenCalledTimes(1)
    expect(freshTaskSession).toHaveBeenCalledWith(job('CL-1', 'claude'))
    q.clearQueue()
  })

  it('re-checks at the reset time including delays above 2^31-1 ms', async () => {
    vi.useFakeTimers()
    const base = Date.UTC(2026, 11, 7, 12, 0, 0)
    vi.setSystemTime(base)
    const far = base + 2_500_000_000
    currentHold = { window: 'seven_day', minutes: 10_080, usedPercent: 95, resetsAt: far }
    const q = await load()
    q.addToQueue([job('CL-FAR', 'claude')])
    expect(q.queueState().items[0]?.status).toBe('waiting')

    await vi.advanceTimersByTimeAsync(2_147_483_647)
    expect(q.queueState().items[0]?.status).toBe('waiting')
    expect(freshTaskSession).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(far - Date.now())
    expect(q.queueState().items[0]?.status).toBe('starting')
    expect(freshTaskSession).toHaveBeenCalledTimes(1)
    q.clearQueue()
  })

  it('wakes up when plan limits are read for the title bar', async () => {
    const resetsAt = Date.now() + 600_000
    currentHold = { window: 'five_hour', minutes: 300, usedPercent: 85, resetsAt }
    const q = await load()
    q.addToQueue([job('CL-1', 'claude')])
    expect(q.queueState().items[0]?.status).toBe('waiting')

    currentHold = undefined
    for (const listener of triggerListeners) listener()
    expect(q.queueState().items[0]?.status).toBe('starting')
    expect(freshTaskSession).toHaveBeenCalledTimes(1)
    q.clearQueue()
  })
})
