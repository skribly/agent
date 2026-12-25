/*
 * Continuing a session after its usage limit resets: the message goes out a minute after the reset and only when the
 * session still waits, asks nothing and nobody typed in it since the wish.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RESUME_MARGIN_MS, RESUME_TEXT } from '../src/shared/usage-limit'
import type { TerminalInfo } from '../src/shared/types'

const NOW = Date.parse('2026-12-24T12:00:00Z')
const RESET = NOW + 3_600_000

const state = vi.hoisted(() => ({
  pane: undefined as TerminalInfo | undefined,
  input: 0,
  sent: [] as string[]
}))

vi.mock('../src/main/services/pty', () => ({
  getTerminal: () => state.pane,
  lastInputAt: () => state.input,
  sendText: (id: string, text: string) => state.sent.push(`${id}:${text}`),
  armLimitResume: (_id: string, armed: boolean) => {
    if (!state.pane?.limit) throw new Error('no limit')
    state.pane = { ...state.pane, limit: { ...state.pane.limit, armed: armed || undefined } }
  }
}))

const { limitResume } = await import('../src/main/services/limit-resume')

const pane = (patch: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id: 't1',
  kind: 'claude',
  agent: 'claude',
  title: 'Claude',
  cwd: '/p',
  status: 'idle',
  startedAt: '2026-12-24T10:00:00Z',
  seen: true,
  limit: { resets: '1pm', until: RESET },
  ...patch
})

const reachReset = () => vi.advanceTimersByTime(RESET - NOW + RESUME_MARGIN_MS)

describe('limitResume', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    Object.assign(state, { pane: pane(), input: NOW - 1000, sent: [] })
  })
  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('continues once, a minute after the reset', () => {
    limitResume('t1', true)
    limitResume('t1', true)
    expect(state.pane?.limit?.armed).toBe(true)
    vi.advanceTimersByTime(RESET - NOW + RESUME_MARGIN_MS - 1)
    expect(state.sent).toEqual([])
    vi.advanceTimersByTime(1)
    expect(state.sent).toEqual([`t1:${RESUME_TEXT}`])
    expect(state.pane?.limit?.armed).toBeUndefined()
  })

  it('sends nothing after the wish is taken back', () => {
    limitResume('t1', true)
    limitResume('t1', false)
    reachReset()
    expect(state.sent).toEqual([])
  })

  it('sends nothing over a question, typed text, a new turn or a closed pane', () => {
    limitResume('t1', true)
    state.pane = { ...pane({ status: 'blocked' }), limit: state.pane?.limit }
    reachReset()
    vi.setSystemTime(NOW)
    state.pane = pane()
    limitResume('t1', true)
    state.input = NOW + 5
    reachReset()
    vi.setSystemTime(NOW)
    Object.assign(state, { pane: pane(), input: 0 })
    limitResume('t1', true)
    state.pane = pane({ limit: undefined })
    reachReset()
    vi.setSystemTime(NOW)
    state.pane = pane()
    limitResume('t1', true)
    state.pane = undefined
    reachReset()
    expect(state.sent).toEqual([])
  })

  it('refuses a session without a known reset time', () => {
    state.pane = pane({ limit: {} })
    expect(() => limitResume('t1', true)).toThrow('odnowi')
  })
})
