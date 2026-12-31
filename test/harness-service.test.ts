/*
 * Tests of the harness service with the app around it faked: the status of panes, chat turns and pipeline steps reach
 * the state of the day, a restart keeps it, midnight starts a new one, and the use of today is shown only once it was
 * read, for the right day, without polling.
 */
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PipelineRun, TerminalInfo, TerminalStatus } from '../src/shared/types'

const files = vi.hoisted(() => new Map<string, unknown>())
const fake = vi.hoisted(() => ({
  panes: [] as unknown[],
  acp: [] as unknown[],
  chats: [] as string[],
  runs: [] as string[],
  use: undefined as unknown,
  chatTurn: undefined as ((id: string, failed: boolean) => void) | undefined,
  run: undefined as ((run: unknown) => void) | undefined
}))
const emit = vi.hoisted(() => vi.fn<(name: string, payload: unknown) => void>())
const dayUse = vi.hoisted(() => vi.fn<() => Promise<unknown>>())
const events = new EventEmitter()

vi.mock('../src/main/bus', () => ({ emit }))
vi.mock('../src/main/store', () => ({
  readJson: (name: string, fallback: unknown) => files.get(name) ?? fallback,
  writeJson: (name: string, value: unknown) => files.set(name, value)
}))
vi.mock('../src/main/services/pty', () => ({ listTerminals: () => fake.panes, terminalEvents: events }))
vi.mock('../src/main/services/acp/panes', () => ({ listAcpPanes: () => fake.acp }))
vi.mock('../src/main/services/settings', () => ({ onSettingsChange: () => () => undefined }))
vi.mock('../src/main/services/cost', () => ({ dayUse }))
vi.mock('../src/main/services/chat', () => ({
  runningChatIds: () => fake.chats,
  onChatRunningChange: () => () => undefined,
  onChatTurn: (listener: (id: string, failed: boolean) => void) => {
    fake.chatTurn = listener
    return () => (fake.chatTurn = undefined)
  }
}))
vi.mock('../src/main/services/pipelines', () => ({
  runningPipelineIds: () => fake.runs,
  pipelineWaiting: () => [],
  onPipelineRun: (listener: (run: unknown) => void) => {
    fake.run = listener
    return () => (fake.run = undefined)
  }
}))

const OVER_ACP: Partial<TerminalInfo> = { kind: 'shell', agent: undefined, acp: { agentId: 'a', name: 'A' } }

const load = async () => {
  vi.resetModules()
  const service = await import('../src/main/services/harness')
  service.startHarness()
  return service
}

const pane = (id: string, status: TerminalStatus, extra: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id,
  kind: 'claude',
  agent: 'claude',
  title: id,
  cwd: '/work',
  status,
  startedAt: '',
  seen: false,
  ...extra
})

const status = (info: TerminalInfo): void => {
  events.emit('status', info)
}

const turn = (id: string, extra: Partial<TerminalInfo> = {}): void => {
  status(pane(id, 'working', extra))
  vi.advanceTimersByTime(10_000)
  status(pane(id, 'done', extra))
}

const run = (steps: Array<PipelineRun['steps'][number]['status']>, state: PipelineRun['status'] = 'running') =>
  fake.run?.({ id: 'r1', status: state, steps: steps.map((s, i) => ({ stepId: `s${i}`, status: s, output: '' })) })

const changes = (): number => emit.mock.calls.filter(([name]) => name === 'harness:changed').length

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 22, 0, 0) })
  files.clear()
  events.removeAllListeners()
  emit.mockClear()
  dayUse.mockReset()
  Object.assign(fake, { panes: [], acp: [], chats: [], runs: [], use: undefined })
  dayUse.mockImplementation(async () => fake.use)
})

afterEach(() => vi.useRealTimers())

describe('the harness of real sessions', () => {
  it('counts the turns of panes, chats and pipelines of today', async () => {
    const { harnessState, stopHarness } = await load()
    turn('a')
    turn('a')
    turn('acp-1', OVER_ACP)
    fake.chatTurn?.('chat', false)
    fake.chatTurn?.('chat', true)
    run(['running', 'pending'])
    run(['done', 'running'])
    run(['done', 'failed'])
    expect(harnessState()).toMatchObject({ day: '2026-12-28', today: { sessions: 4, turns: 5, failed: 2 } })
    stopHarness()
  })

  it('leaves out shells and hidden panes', async () => {
    const { harnessState, stopHarness } = await load()
    turn('shell', { kind: 'shell', agent: undefined })
    turn('hidden', { hidden: true })
    expect(harnessState().today).toEqual({ sessions: 0, turns: 0, failed: 0 })
    stopHarness()
  })

  it('counts a pane that works now, in a terminal or over ACP', async () => {
    const { harnessState, stopHarness } = await load()
    fake.panes = [pane('a', 'working'), pane('b', 'idle')]
    fake.acp = [pane('acp-1', 'working', OVER_ACP)]
    fake.chats = ['chat']
    fake.runs = ['r1']
    expect(harnessState()).toMatchObject({ chats: 1, runs: 1, today: { sessions: 4, turns: 0, failed: 0 } })
    stopHarness()
  })

  it('keeps the day over a restart and starts a new one after midnight', async () => {
    const first = await load()
    turn('a')
    first.stopHarness()
    events.removeAllListeners()
    const second = await load()
    turn('b')
    expect(second.harnessState().today).toEqual({ sessions: 2, turns: 2, failed: 0 })
    vi.advanceTimersByTime(1000)
    const before = changes()
    vi.setSystemTime(new Date(2026, 11, 29, 0, 0, 0))
    vi.advanceTimersByTime(3 * 3_600_000)
    expect(changes()).toBeGreaterThan(before)
    expect(second.harnessState()).toMatchObject({ day: '2026-12-29', today: { sessions: 0, turns: 0, failed: 0 } })
    second.stopHarness()
  })

  it('shows the use of today once it was read, and never the one of yesterday', async () => {
    const { harnessState, stopHarness } = await load()
    fake.use = { tokens: 1200, usd: 0.4, unpriced: 0 }
    expect(harnessState().use).toBeUndefined()
    await vi.advanceTimersByTimeAsync(300)
    expect(changes()).toBe(1)
    expect(harnessState().use).toEqual(fake.use)
    await vi.advanceTimersByTimeAsync(300)
    expect(changes()).toBe(1)
    vi.setSystemTime(new Date(2026, 11, 29, 8, 0, 0))
    fake.use = undefined
    expect(harnessState().use).toBeUndefined()
    stopHarness()
  })

  it('reads nothing on its own and says once more after a turn that the use moved', async () => {
    const { stopHarness } = await load()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(changes()).toBe(0)
    turn('a')
    await vi.advanceTimersByTimeAsync(300)
    expect(changes()).toBe(1)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(changes()).toBe(2)
    expect(dayUse).not.toHaveBeenCalled()
    stopHarness()
  })
})
