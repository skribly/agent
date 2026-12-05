/*
 * Auto-compact: the decision for a finished Claude Code turn and the service that types /compact once per session.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '../src/shared/types'
import { autoCompactDue } from '../src/shared/compact'

const state = vi.hoisted(() => ({
  settings: { autoCompact: true, compactAt: 150_000 },
  tokens: 0 as number | undefined,
  input: 0,
  sent: [] as string[]
}))

vi.mock('../src/main/services/settings', () => ({ getSettings: () => state.settings }))
vi.mock('../src/main/services/agent-tools', () => ({
  terminalStats: () => ({ subagents: 0, subagentsRunning: 0, contextTokens: state.tokens })
}))
vi.mock('../src/main/services/pty', () => ({
  terminalEvents: { on: vi.fn<() => void>(), off: vi.fn<() => void>() },
  sendText: (id: string, text: string) => state.sent.push(`${id}:${text}`),
  lastInputAt: () => state.input
}))

const { onTerminalStatus } = await import('../src/main/services/auto-compact')

const info = (patch: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id: 't1',
  kind: 'claude',
  title: 'Claude',
  cwd: '/p',
  status: 'done',
  startedAt: '2026-11-28T10:00:00Z',
  agent: 'claude',
  seen: false,
  ...patch
})

const due = {
  enabled: true,
  threshold: 150_000,
  tokens: 160_000,
  previous: 'working' as const,
  status: 'done' as const,
  agent: 'claude',
  sent: false
}

const turn = (patch: Partial<TerminalInfo> = {}): void => {
  onTerminalStatus(info({ status: 'working' }))
  onTerminalStatus(info(patch))
}

describe('autoCompactDue', () => {
  it('fires on a finished large Claude Code turn', () => {
    expect(autoCompactDue(due)).toBe(true)
    expect(autoCompactDue({ ...due, status: 'idle' })).toBe(true)
  })

  it('stays off when disabled, sent, hidden, limited, small, busy or another agent', () => {
    expect(autoCompactDue({ ...due, enabled: false })).toBe(false)
    expect(autoCompactDue({ ...due, threshold: 0 })).toBe(false)
    expect(autoCompactDue({ ...due, sent: true })).toBe(false)
    expect(autoCompactDue({ ...due, hidden: true })).toBe(false)
    expect(autoCompactDue({ ...due, limited: true })).toBe(false)
    expect(autoCompactDue({ ...due, tokens: 149_999 })).toBe(false)
    for (const status of ['working', 'blocked', 'starting'] as const)
      expect(autoCompactDue({ ...due, status })).toBe(false)
    expect(autoCompactDue({ ...due, previous: 'idle' })).toBe(false)
    expect(autoCompactDue({ ...due, typing: true })).toBe(false)
    expect(autoCompactDue({ ...due, agent: 'codex' })).toBe(false)
  })
})

describe('auto-compact service', () => {
  beforeEach(() => {
    state.settings = { autoCompact: true, compactAt: 150_000 }
    state.tokens = 0
    state.sent = []
    state.input = 0
    onTerminalStatus(info({ status: 'exited' }))
  })

  it('types /compact once until the context drops', () => {
    state.tokens = 180_000
    turn()
    onTerminalStatus(info())
    turn({ status: 'idle' })
    expect(state.sent).toEqual(['t1:/compact'])
    state.tokens = 20_000
    turn()
    state.tokens = 170_000
    turn({ status: 'idle' })
    expect(state.sent).toEqual(['t1:/compact', 't1:/compact'])
  })

  it('does nothing when the switch is off, on a limit stop, without a finished turn or while typing', () => {
    state.tokens = 180_000
    state.settings = { autoCompact: false, compactAt: 150_000 }
    turn()
    state.settings = { autoCompact: true, compactAt: 150_000 }
    turn({ limit: { resets: '3pm' } })
    onTerminalStatus(info({ status: 'working' }))
    onTerminalStatus(info({ status: 'blocked' }))
    onTerminalStatus(info())
    state.input = Date.now()
    turn()
    expect(state.sent).toEqual([])
  })

  it('forgets a closed pane', () => {
    state.tokens = 180_000
    turn()
    onTerminalStatus(info({ status: 'exited' }))
    turn()
    expect(state.sent).toEqual(['t1:/compact', 't1:/compact'])
  })
})
