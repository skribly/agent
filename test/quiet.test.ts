/*
 * Tests of quiet notifications: the decision for one session (focused or not, visible or not, muted or not), the
 * reading of stored settings, and the folding of notices that arrive close together, all with a fixed clock.
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_QUIET,
  FOLD_MS,
  decideNotice,
  dueAt,
  fold,
  hold,
  normalizeQuiet,
  release,
  type Notice,
  type NoticeContext
} from '../src/shared/quiet'

const T0 = 1_700_000_000_000
const ctx = (over: Partial<NoticeContext> = {}): NoticeContext => ({
  enabled: true,
  windowFocused: false,
  paneVisible: false,
  agent: 'claude',
  projectId: 'p1',
  quiet: DEFAULT_QUIET,
  ...over
})
const notice = (id: string, status: Notice['status'] = 'done'): Notice => ({ id, title: id, status })

describe('decideNotice', () => {
  it('shows when the window is not focused, whether or not the pane is visible', () => {
    expect(decideNotice(ctx({ windowFocused: false, paneVisible: true }))).toEqual({ show: true })
    expect(decideNotice(ctx({ windowFocused: false, paneVisible: false }))).toEqual({ show: true })
  })

  it('shows when the window is focused but the pane is not visible', () => {
    expect(decideNotice(ctx({ windowFocused: true, paneVisible: false }))).toEqual({ show: true })
  })

  it('never shows for a session the person is looking at', () => {
    expect(decideNotice(ctx({ windowFocused: true, paneVisible: true }))).toEqual({ show: false, reason: 'watching' })
  })

  it('shows nothing when notifications are switched off', () => {
    expect(decideNotice(ctx({ enabled: false }))).toEqual({ show: false, reason: 'disabled' })
  })

  it('mutes an agent', () => {
    const quiet = { ...DEFAULT_QUIET, mutedAgents: ['claude'] }
    expect(decideNotice(ctx({ quiet }))).toEqual({ show: false, reason: 'muted' })
    expect(decideNotice(ctx({ quiet, agent: 'codex' }))).toEqual({ show: true })
  })

  it('mutes a project', () => {
    const quiet = { ...DEFAULT_QUIET, mutedProjects: ['p1'] }
    expect(decideNotice(ctx({ quiet }))).toEqual({ show: false, reason: 'muted' })
    expect(decideNotice(ctx({ quiet, projectId: 'p2' }))).toEqual({ show: true })
    expect(decideNotice(ctx({ quiet, projectId: undefined }))).toEqual({ show: true })
  })
})

describe('normalizeQuiet', () => {
  it('is silent and mutes nothing by default', () => {
    expect(normalizeQuiet(undefined)).toEqual({ sound: false, mutedAgents: [], mutedProjects: [] })
    expect(DEFAULT_QUIET.sound).toBe(false)
  })

  it('keeps well formed values and drops the rest', () => {
    expect(normalizeQuiet({ sound: true, mutedAgents: ['a', 'a', 3, ''], mutedProjects: 'x' })).toEqual({
      sound: true,
      mutedAgents: ['a'],
      mutedProjects: []
    })
    expect(normalizeQuiet({ sound: 'yes' }).sound).toBe(false)
  })
})

describe('folding', () => {
  it('waits for the window before anything is shown', () => {
    const state = hold(undefined, notice('a'), T0)
    expect(dueAt(state)).toBe(T0 + FOLD_MS)
    expect(release(state, T0 + FOLD_MS - 1)).toBeUndefined()
  })

  it('shows one notice by itself when it is alone', () => {
    const state = hold(undefined, notice('a', 'blocked'), T0)
    expect(release(state, T0 + FOLD_MS)).toEqual({ kind: 'single', notice: notice('a', 'blocked') })
  })

  it('folds several sessions into one that counts them', () => {
    let state = hold(undefined, notice('a'), T0)
    state = hold(state, notice('b'), T0 + 1000)
    state = hold(state, notice('c', 'blocked'), T0 + 3999)
    expect(state.since).toBe(T0)
    expect(release(state, T0 + FOLD_MS)).toEqual({ kind: 'folded', count: 3 })
  })

  it('does not let a message from the tracker replace a held question of its session', () => {
    const state = hold(hold(undefined, notice('a', 'blocked'), T0), notice('a', 'message'), T0 + 500)
    expect(state.held).toEqual([notice('a', 'blocked')])
    expect(hold(state, notice('b', 'message'), T0 + 600).held).toHaveLength(2)
  })

  it('counts a session once when it notices twice', () => {
    let state = hold(undefined, notice('a', 'done'), T0)
    state = hold(state, notice('a', 'blocked'), T0 + 500)
    expect(release(state, T0 + FOLD_MS)).toEqual({ kind: 'single', notice: notice('a', 'blocked') })
  })

  it('drops sessions that no longer wait and folds what is left', () => {
    let state = hold(undefined, notice('a'), T0)
    state = hold(state, notice('b'), T0 + 10)
    expect(release(state, T0 + FOLD_MS, (id) => id === 'b')).toEqual({ kind: 'single', notice: notice('b') })
    expect(release(state, T0 + FOLD_MS, () => false)).toBeUndefined()
  })

  it('shows nothing for nothing held', () => {
    expect(fold([])).toBeUndefined()
    expect(release(undefined, T0)).toBeUndefined()
  })
})
