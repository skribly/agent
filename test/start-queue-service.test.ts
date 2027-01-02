/*
 * Tests the background start queue of the main process (src/main/services/start-queue.ts) with fake jobs: invalid
 * jobs are left out and at most 50 are taken per call; no more jobs start at once than the limit, and the next one
 * starts when one ends, done or failed (with its message); an estimate fetches its task through the tracker client
 * and runs the estimate stage; a resume of the last session resumes that session and a fresh one starts a new
 * session; clearing keeps only the jobs that are starting; every change is published on the bus.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QueueJob, QueueState } from '../src/shared/types'

type Deferred = { resolve: (id: string) => void; reject: (error: Error) => void }
const pending: Deferred[] = []
const started = (): Promise<{ id: string }> =>
  new Promise((resolve, reject) => pending.push({ resolve: (id) => resolve({ id }), reject }))

const emit = vi.fn<(event: string, state: QueueState) => void>()
const runTaskStage = vi.fn<(opts: Record<string, unknown>) => Promise<{ terminal: { id: string } }>>()
const get = vi.fn<(key: string) => Promise<{ key: string }>>()
const freshTaskSession = vi.fn<(job: QueueJob) => Promise<{ id: string }>>()
const historyResumeTask = vi.fn<(agent: string, sessionId: string, key: string) => Promise<{ id: string }>>()
let limit = 2

vi.mock('../src/main/bus', () => ({ emit }))
vi.mock('../src/main/services/settings', () => ({ getSettings: () => ({ startQueueLimit: limit }) }))
vi.mock('../src/main/services/limit-brake', () => ({
  claudeHold: () => undefined,
  onBrakeTrigger: () => () => undefined
}))
vi.mock('../src/main/services/task-stage', () => ({ runTaskStage }))
vi.mock('../src/main/services/trackers', () => ({ client: async () => ({ get }) }))
vi.mock('../src/main/services/recent-work', () => ({ freshTaskSession }))
vi.mock('../src/main/services/session-history', () => ({ historyResumeTask }))

const fresh = (key: string): QueueJob => ({ kind: 'resume', projectId: 'p', key, agent: 'claude', mode: 'fresh' })
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

async function load() {
  vi.resetModules()
  return import('../src/main/services/start-queue')
}

beforeEach(() => {
  vi.clearAllMocks()
  pending.length = 0
  limit = 2
  freshTaskSession.mockImplementation(started)
  historyResumeTask.mockImplementation(started)
  get.mockImplementation(async (key) => ({ key }))
  runTaskStage.mockImplementation(async () => ({ terminal: await started() }))
})

describe('start queue', () => {
  it('leaves out invalid jobs and takes at most 50 per call', async () => {
    const q = await load()
    const bad = [
      { kind: 'estimate', projectId: 'p', key: 'A-1', agent: 'claude' },
      { kind: 'resume', projectId: 'p', key: 'A-2', agent: 'claude', mode: 'last' },
      { kind: 'resume', projectId: '', key: 'A-3', agent: 'claude', mode: 'fresh' }
    ] as QueueJob[]
    expect(q.addToQueue(bad).items).toStrictEqual([])
    const many = Array.from({ length: 60 }, (_, i) => fresh(`T-${i}`))
    expect(q.addToQueue(many).items).toHaveLength(50)
    expect(q.clearQueue().items).toHaveLength(2)
  })

  it('starts no more than the limit and the next one when a job ends', async () => {
    const q = await load()
    const state = q.addToQueue([fresh('A-1'), fresh('A-2'), fresh('A-3')])
    expect(state.items.map((i) => i.status)).toStrictEqual(['starting', 'starting', 'waiting'])
    expect(state.items[0]?.label).toBe('Nowa sesja: A-1')
    expect(freshTaskSession).toHaveBeenCalledTimes(2)
    pending[0]?.resolve('term-1')
    await flush()
    const after = q.queueState().items
    expect(after.map((i) => i.status)).toStrictEqual(['done', 'starting', 'starting'])
    expect(after[0]?.terminalId).toBe('term-1')
    pending[1]?.reject(new Error('no agent'))
    await flush()
    expect(q.queueState().items[1]).toMatchObject({ status: 'failed', error: 'no agent' })
    expect(emit).toHaveBeenCalledWith('queue:state', expect.objectContaining({ limit: 2 }))
  })

  it('runs an estimate through the tracker and the estimate stage', async () => {
    const q = await load()
    q.addToQueue([{ kind: 'estimate', projectId: 'p', trackerId: 't', key: 'E-1', agent: 'codex', model: 'm' }])
    await flush()
    expect(get).toHaveBeenCalledWith('E-1')
    expect(runTaskStage).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p', task: { key: 'E-1' }, agent: 'codex', stage: 'estimate', model: 'm' })
    )
    expect(q.queueState().items[0]?.label).toBe('Pobierz i wyceń E-1')
  })

  it('resumes the last session or starts a fresh one', async () => {
    const q = await load()
    q.addToQueue([{ kind: 'resume', projectId: 'p', key: 'R-1', agent: 'claude', mode: 'last', sessionId: 's1' }])
    expect(historyResumeTask).toHaveBeenCalledWith('claude', 's1', 'R-1')
    expect(q.queueState().items[0]?.label).toBe('Wznów: R-1')
    q.addToQueue([fresh('R-2')])
    expect(freshTaskSession).toHaveBeenCalledWith(fresh('R-2'))
  })

  it('keeps only the starting jobs when cleared', async () => {
    limit = 1
    const q = await load()
    q.addToQueue([fresh('C-1'), fresh('C-2'), fresh('C-3')])
    const cleared = q.clearQueue()
    expect(cleared.items.map((i) => i.status)).toStrictEqual(['starting'])
    pending[0]?.resolve('term')
    await flush()
    expect(freshTaskSession).toHaveBeenCalledTimes(1)
    expect(q.queueState().items.map((i) => i.status)).toStrictEqual(['done'])
  })
})
