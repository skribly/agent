/*
 * Settling sessions automatically: the pure rules (who may be settled, days without activity, merged commits) and the
 * service that watches activity, asks gh about the branch of a session and sets the mark, on in-memory files. The times
 * of the last activity that the service gives to the reminder about left sessions are checked here too.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DAY_MS,
  canSettle,
  inactiveFor,
  mergedHeads,
  normalizeSettleDays,
  parsePulls,
  sanitizeActivities
} from '../src/shared/session-settle'
import type { SessionParks } from '../src/shared/session-park'
import type { TerminalInfo } from '../src/shared/types'
import type * as Service from '../src/main/services/session-settle'

const ok = (stdout: string) => ({ code: 0, stdout, stderr: '' })
const HEAD = 'a'.repeat(40)
const TIP = 'b'.repeat(40)
const NOW = Date.parse('2026-12-24T12:00:00Z')

const state = vi.hoisted(() => ({
  files: new Map<string, unknown>(),
  list: [] as TerminalInfo[],
  parks: {} as SessionParks,
  input: 0,
  branch: 'feat/x',
  head: '',
  ancestor: false,
  pulls: '[]',
  gh: [] as string[][],
  visible: true,
  offline: false,
  told: [] as unknown[]
}))

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, isVisible: () => state.visible, isMinimized: () => false }]
  }
}))
vi.mock('../src/main/bus', () => ({ emit: (name: string, payload: unknown) => state.told.push([name, payload]) }))
vi.mock('../src/main/store', () => ({
  readJson: <T>(name: string, fallback: T): T => (state.files.get(name) as T) ?? fallback,
  writeJson: (name: string, value: unknown) => state.files.set(name, structuredClone(value))
}))
vi.mock('../src/main/env', () => ({
  which: () => '/bin/gh',
  run: async (file: string, args: string[]) => {
    if (file === '/bin/gh') {
      state.gh.push(args)
      return ok(state.pulls)
    }
    if (args[0] === 'branch') return ok(`${state.branch}\n`)
    if (args[0] === 'rev-parse') return ok(`${state.head}\n`)
    return { code: state.ancestor ? 0 : 1, stdout: '', stderr: '' }
  }
}))
vi.mock('../src/main/services/network', () => ({ guard: () => undefined, isNetworkSwitchOn: () => state.offline }))
vi.mock('../src/main/services/projects', () => ({ getProject: () => ({ config: { baseBranch: 'trunk' } }) }))
vi.mock('../src/main/services/pty', () => ({
  lastInputAt: () => state.input,
  listTerminals: () => state.list,
  terminalEvents: { on: () => undefined, off: () => undefined }
}))
vi.mock('../src/main/services/session-park', () => ({
  listParks: () => state.parks,
  setPark: (id: string, patch: { settledAt: number }) => (state.parks = { ...state.parks, [id]: patch })
}))
vi.mock('../src/main/services/settings', () => ({ getSettings: () => ({}), onSettingsChange: () => () => undefined }))

const session = (patch: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id: 't1',
  kind: 'claude',
  agent: 'claude',
  title: 'Claude',
  cwd: '/p',
  projectId: 'p',
  status: 'idle',
  startedAt: '2026-12-01T10:00:00Z',
  seen: true,
  ...patch
})

describe('the rules', () => {
  it('accepts only the offered numbers of days', () => {
    expect(normalizeSettleDays(7)).toBe(7)
    for (const value of [2, -1, '7', undefined, Number.NaN]) expect(normalizeSettleDays(value)).toBe(0)
  })
  it('settles only a resting agent session that is not parked', () => {
    expect(canSettle(session(), undefined, NOW)).toBe(true)
    expect(canSettle(session({ status: 'exited' }), undefined, NOW)).toBe(true)
    for (const status of ['working', 'blocked', 'starting'] as const)
      expect(canSettle(session({ status }), undefined, NOW)).toBe(false)
    expect(canSettle(session({ hidden: true }), undefined, NOW)).toBe(false)
    expect(canSettle(session({ kind: 'shell', agent: undefined }), undefined, NOW)).toBe(false)
    expect(canSettle(session(), { pinned: true }, NOW)).toBe(false)
    expect(canSettle(session(), { snoozeUntil: NOW + 1 }, NOW)).toBe(false)
    expect(canSettle(session(), { settledAt: NOW }, NOW)).toBe(false)
  })
  it('counts whole days and never with the setting off', () => {
    expect(inactiveFor({ at: NOW - 3 * DAY_MS }, 3, NOW)).toBe(true)
    expect(inactiveFor({ at: NOW - 3 * DAY_MS + 1 }, 3, NOW)).toBe(false)
    expect(inactiveFor({ at: 1 }, 0, NOW)).toBe(false)
    expect(inactiveFor(undefined, 3, NOW)).toBe(false)
  })
  it('takes merged commits only when no pull request of the branch is open', () => {
    const merged = { state: 'MERGED', headRefOid: TIP }
    expect(mergedHeads(parsePulls([merged, { state: 'closed', headRefOid: HEAD }]))).toEqual([TIP])
    expect(mergedHeads(parsePulls([merged, { state: 'OPEN', headRefOid: HEAD }]))).toEqual([])
    expect(parsePulls([null, { state: 'MERGED', headRefOid: '--x' }, 3])).toEqual([])
    expect(parsePulls('no')).toEqual([])
  })
  it('drops damaged activity records', () => {
    expect(sanitizeActivities({ a: { at: 5, merged: HEAD }, b: { at: 'x' }, c: null })).toEqual({
      a: { at: 5, merged: HEAD }
    })
    expect(sanitizeActivities([])).toEqual({})
  })
})

describe('the service', () => {
  let svc: typeof Service
  const days = { settleAfterDays: 3, settleMerged: false }
  const merged = { settleAfterDays: 0, settleMerged: true }

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    vi.resetModules()
    state.files.clear()
    Object.assign(state, { parks: {}, input: 0, branch: 'feat/x', head: HEAD, ancestor: false, gh: [], visible: true })
    state.offline = false
    state.told = []
    state.list = [session()]
    state.pulls = JSON.stringify([{ state: 'MERGED', headRefOid: HEAD }])
    svc = await import('../src/main/services/session-settle')
  })
  afterEach(() => vi.useRealTimers())

  it('settles after the chosen days, counted across a restart', async () => {
    expect(await svc.sweepSessions(days)).toEqual([])
    vi.setSystemTime(NOW + 2 * DAY_MS)
    vi.resetModules()
    svc = await import('../src/main/services/session-settle')
    state.list = [session({ restored: true })]
    svc.onSessionStatus(session({ restored: true, status: 'working' }))
    expect(await svc.sweepSessions(days)).toEqual([])
    vi.setSystemTime(NOW + 3 * DAY_MS)
    expect(await svc.sweepSessions(days)).toEqual(['t1'])
    expect(state.parks.t1?.settledAt).toBe(NOW + 3 * DAY_MS)
    expect(state.gh).toEqual([])
  })

  it('starts the count anew after a turn, typed text or a reopened session', async () => {
    await svc.sweepSessions(days)
    vi.setSystemTime(NOW + 2 * DAY_MS)
    svc.onSessionStatus(session({ status: 'working' }))
    vi.setSystemTime(NOW + 4 * DAY_MS)
    expect(await svc.sweepSessions(days)).toEqual([])
    state.input = NOW + 4 * DAY_MS
    vi.setSystemTime(NOW + 6 * DAY_MS)
    expect(await svc.sweepSessions(days)).toEqual([])
    vi.setSystemTime(NOW + 7 * DAY_MS)
    expect(await svc.sweepSessions(days)).toEqual(['t1'])
    state.parks = {}
    svc.sessionUsed('t1')
    expect(await svc.sweepSessions(days)).toEqual([])
  })

  it('settles once per merged commit', async () => {
    expect(await svc.sweepSessions(merged)).toEqual(['t1'])
    expect(state.gh[0]).toContain('feat/x')
    state.parks = {}
    svc.sessionUsed('t1')
    expect(await svc.sweepSessions(merged)).toEqual([])
    state.head = TIP
    state.pulls = JSON.stringify([{ state: 'MERGED', headRefOid: TIP }])
    expect(await svc.sweepSessions(merged)).toEqual(['t1'])
  })

  it('counts a merge only when the commit in the folder is part of it', async () => {
    state.pulls = JSON.stringify([{ state: 'MERGED', headRefOid: TIP }])
    expect(await svc.sweepSessions(merged)).toEqual([])
    state.ancestor = true
    expect(await svc.sweepSessions(merged)).toEqual(['t1'])
  })

  it('never asks gh for a base branch, offline or without a project', async () => {
    state.branch = 'trunk'
    expect(await svc.sweepSessions(merged)).toEqual([])
    state.branch = 'main'
    expect(await svc.sweepSessions(merged)).toEqual([])
    state.branch = ''
    expect(await svc.sweepSessions(merged)).toEqual([])
    state.branch = 'feat/x'
    state.offline = true
    expect(await svc.sweepSessions(merged)).toEqual([])
    state.offline = false
    state.list = [session({ projectId: undefined }), session({ id: 't2', machine: 'm' })]
    expect(await svc.sweepSessions(merged)).toEqual([])
    expect(state.gh).toEqual([])
  })

  it('starts to count a session at the first question about it and keeps the time across a restart', async () => {
    expect(svc.sessionActivity(['t1', 'chat-1'])).toEqual({ t1: NOW, 'chat-1': NOW })
    vi.advanceTimersByTime(2000)
    vi.setSystemTime(NOW + 2 * DAY_MS)
    vi.resetModules()
    svc = await import('../src/main/services/session-settle')
    expect(svc.sessionActivity(['t1', 'chat-1'])).toEqual({ t1: NOW, 'chat-1': NOW })
    state.input = NOW + DAY_MS
    expect(svc.sessionActivity(['t1'])).toEqual({ t1: NOW + DAY_MS })
  })

  it('tells about a new activity once a minute', () => {
    svc.sessionUsed('chat-1')
    svc.sessionUsed('chat-1')
    expect(state.told).toEqual([['session:activity', { id: 'chat-1', at: NOW }]])
    vi.setSystemTime(NOW + 60_000)
    svc.sessionUsed('chat-1')
    expect(state.told).toHaveLength(2)
  })

  it('a check for settling keeps the times of chats, and a start drops those of closed sessions', async () => {
    svc.sessionActivity(['t1', 'chat-1', 'gone'])
    vi.setSystemTime(NOW + DAY_MS)
    await svc.sweepSessions(days)
    expect(svc.sessionActivity(['chat-1'])).toEqual({ 'chat-1': NOW })
    svc.pruneActivities(['t1', 'chat-1'])
    vi.advanceTimersByTime(2000)
    expect(Object.keys(state.files.get('session-activity') as object)).toEqual(['t1', 'chat-1'])
  })

  it('leaves the session alone when the answer of gh cannot be read', async () => {
    state.pulls = 'not json'
    expect(await svc.sweepSessions(merged)).toEqual([])
    expect(state.parks).toEqual({})
  })
})
