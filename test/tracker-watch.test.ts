/*
 * Tests the tracker watcher logic with fake tracker clients and an in-memory store: the first check only records, a
 * change in a started task rewrites its file and flags it, own comments are skipped, only changes since the last check
 * are asked for, the flag clears when the person opens the task, and a failing account backs off while the others
 * go on.
 */
import { must } from './helpers/must'
import { describe, expect, it, vi } from 'vitest'
import type { Task, TaskComment, TrackerAccount } from '../src/shared/types'
import {
  BACKOFF_MAX_MS,
  backoffMs,
  createWatcher,
  emptyState,
  FOCUSED_EVERY_MS,
  nextDelay,
  SLOW_GET_MS,
  VISIBLE_EVERY_MS,
  type PollContext,
  type StartedTask,
  type WatchClient,
  type WatchState
} from '../src/main/services/tracker-watch-core'

const account = (id: string): TrackerAccount => ({
  id,
  kind: 'jira',
  name: id,
  url: 'u',
  hasSecret: true,
  user: 'me@x.pl'
})

const comment = (author: string, date: string, body = 'text'): TaskComment => ({ author, date, body })

const task = (key: string, over: Partial<Task> = {}): Task => ({
  key,
  trackerId: 'a',
  trackerKind: 'jira',
  title: key,
  status: 'Open',
  url: 'u',
  updated: '2026-01-01T10:00:00Z',
  labels: [],
  description: 'Body',
  comments: [],
  ...over
})

function setup(opts: { started?: StartedTask[]; accounts?: TrackerAccount[] } = {}) {
  let clock = Date.parse('2026-01-01T12:00:00Z')
  let store: WatchState = emptyState()
  const remote = new Map<string, Task>()
  const sinceSeen: Array<string | undefined> = []
  const written: string[] = []
  const gets = vi.fn<(key: string) => void>()
  let fail = false
  const client = (): WatchClient => ({
    whoami: async () => 'Jan Kowalski',
    mine: async (since) => {
      if (fail) throw new Error('boom')
      sinceSeen.push(since)
      return [...remote.values()]
        .filter((t) => !since || t.updated > since)
        .map((t) => Object.assign({}, t, { description: undefined, comments: undefined }))
    },
    get: async (key) => {
      gets(key)
      const t = remote.get(key)
      if (!t) throw new Error('gone')
      return structuredClone(t)
    }
  })
  const watcher = createWatcher({
    accounts: () => opts.accounts ?? [account('a')],
    client: async () => client(),
    started: () => opts.started ?? [],
    load: () => structuredClone(store),
    save: (s) => {
      store = structuredClone(s)
    },
    now: () => clock,
    writeStarted: (_s, t) => {
      written.push(t.key)
    },
    isOff: (e) => (e as { networkOff?: boolean })?.networkOff === true
  })
  return {
    watcher,
    remote,
    sinceSeen,
    written,
    gets,
    store: () => store,
    advance: (ms: number) => (clock += ms),
    fail: (v: boolean) => (fail = v)
  }
}

describe('first check', () => {
  it('records the list and reports nothing', async () => {
    const t = setup()
    t.remote.set('A-1', task('A-1'))
    const r = await t.watcher.check()
    expect(r.noticed).toEqual([])
    expect(t.watcher.changes()).toEqual([])
    expect(Object.keys(t.store().tasks)).toEqual(['a:A-1'])
    expect(t.sinceSeen).toEqual([undefined])
  })
})

describe('a started task', () => {
  const started: StartedTask[] = [{ trackerId: 'a', key: 'A-1', dir: '/p/.skribly/tasks/A-1' }]
  it('is rewritten, flagged and noticed when someone else comments, with no repeat', async () => {
    const t = setup({ started })
    t.remote.set('A-1', task('A-1'))
    await t.watcher.check()
    t.advance(30_000)
    t.remote.set(
      'A-1',
      task('A-1', {
        updated: '2026-01-01T13:00:00Z',
        comments: [comment('Anna', '2026-01-01T13:00:00Z', 'Please check')]
      })
    )
    const r = await t.watcher.check()
    expect(r.noticed).toHaveLength(1)
    expect(t.written).toEqual(['A-1'])
    expect(t.watcher.changes()[0].comments[0]).toMatchObject({ author: 'Anna', preview: 'Please check' })
    expect((await t.watcher.check()).noticed).toEqual([])
  })
  it('skips a comment written by me', async () => {
    const t = setup({ started })
    t.remote.set('A-1', task('A-1'))
    await t.watcher.check()
    t.remote.set(
      'A-1',
      task('A-1', { updated: '2026-01-01T13:00:00Z', comments: [comment('Jan Kowalski', '2026-01-01T13:00:00Z')] })
    )
    const r = await t.watcher.check()
    expect(r.noticed).toEqual([])
    expect(t.written).toEqual([])
    expect(t.watcher.changes()).toEqual([])
  })
  it('keeps one growing flag until the person opens the task', async () => {
    const t = setup({ started })
    t.remote.set('A-1', task('A-1'))
    await t.watcher.check()
    t.remote.set(
      'A-1',
      task('A-1', { updated: '2026-01-02T00:00:00Z', comments: [comment('Anna', '2026-01-02T00:00:00Z', 'one')] })
    )
    await t.watcher.check()
    t.remote.set(
      'A-1',
      task('A-1', {
        updated: '2026-01-03T00:00:00Z',
        description: 'New body',
        comments: [comment('Anna', '2026-01-02T00:00:00Z', 'one'), comment('Piotr', '2026-01-03T00:00:00Z', 'two')]
      })
    )
    await t.watcher.check()
    const flag = t.watcher.changes()[0]
    expect(flag.comments.map((c) => c.preview)).toEqual(['one', 'two'])
    expect(flag.descriptionChanged).toBe(true)
    expect(t.watcher.markSeen('a', 'A-1')).toBe(true)
    expect(t.watcher.changes()).toEqual([])
    expect(t.watcher.markSeen('a', 'A-1')).toBe(false)
  })
  it('is read one by one, slowly, when it is not on the assigned list', async () => {
    const t = setup({ started })
    t.remote.set('A-1', task('A-1', { updated: '2025-12-01T00:00:00Z' }))
    await t.watcher.check()
    t.advance(30_000)
    await t.watcher.check()
    const first = t.gets.mock.calls.length
    t.advance(30_000)
    await t.watcher.check()
    expect(t.gets.mock.calls.length).toBe(first)
    t.advance(SLOW_GET_MS)
    await t.watcher.check()
    expect(t.gets.mock.calls.length).toBe(first + 1)
  })
})

describe('asking only for changes', () => {
  it('passes the time of the last check, with a margin, from the second check on', async () => {
    const t = setup()
    t.remote.set('A-1', task('A-1', { updated: '2025-12-01T00:00:00Z' }))
    await t.watcher.check()
    t.advance(30_000)
    await t.watcher.check()
    expect(t.sinceSeen[0]).toBeUndefined()
    expect(t.sinceSeen[1]).toBe('2026-01-01T11:59:00.000Z')
  })
  it('does not fetch details for an unchanged task that was not started', async () => {
    const t = setup()
    t.remote.set('A-1', task('A-1'))
    await t.watcher.check()
    await t.watcher.check()
    expect(t.gets).not.toHaveBeenCalled()
  })
  it('flags a task that was not started generically on the first change', async () => {
    const t = setup()
    t.remote.set('A-1', task('A-1'))
    await t.watcher.check()
    t.remote.set('A-1', task('A-1', { updated: '2026-01-05T00:00:00Z', status: 'Done' }))
    const r = await t.watcher.check()
    expect(r.noticed).toHaveLength(1)
    expect(t.watcher.changes()[0]).toMatchObject({ generic: true, statusChanged: { from: 'Open', to: 'Done' } })
  })
})

describe('errors and the switch', () => {
  it('backs off a failing account', async () => {
    const t = setup()
    t.remote.set('A-1', task('A-1'))
    t.fail(true)
    await t.watcher.check()
    expect(t.store().accounts.a.failures).toBe(1)
    const wait = must(t.store().accounts.a.retryAt) - Date.parse('2026-01-01T12:00:00Z')
    t.fail(false)
    await t.watcher.check()
    expect(t.sinceSeen).toEqual([])
    t.advance(wait + 1)
    await t.watcher.check()
    expect(t.sinceSeen).toHaveLength(1)
    expect(t.store().accounts.a.failures).toBe(0)
  })
  it('grows the backoff and caps it', () => {
    expect(backoffMs(1)).toBe(60_000)
    expect(backoffMs(2)).toBe(120_000)
    expect(backoffMs(20)).toBe(BACKOFF_MAX_MS)
  })
  it('does not count a switched-off network as a failure', async () => {
    const off = Object.assign(new Error('off'), { networkOff: true })
    let saved: WatchState = emptyState()
    const watcher = createWatcher({
      accounts: () => [account('a')],
      client: async () => {
        throw off
      },
      started: () => [],
      load: emptyState,
      save: (s) => {
        saved = s
      },
      now: () => 1,
      writeStarted: () => undefined,
      isOff: (e) => e === off
    })
    await watcher.check()
    expect(saved.accounts.a?.failures).toBeUndefined()
  })
  it('forgets accounts that no longer exist', async () => {
    const t = setup()
    t.remote.set('A-1', task('A-1'))
    await t.watcher.check()
    let saved: WatchState = t.store()
    const gone = createWatcher({
      accounts: () => [],
      client: async () => {
        throw new Error('none')
      },
      started: () => [],
      load: () => structuredClone(saved),
      save: (s) => {
        saved = s
      },
      now: () => 1,
      writeStarted: () => undefined,
      isOff: () => false
    })
    await gone.check()
    expect(Object.keys(saved.tasks)).toEqual([])
  })
})

describe('own changes made in the app', () => {
  it('acceptOwn takes a status change made by me without a flag', async () => {
    const t = setup()
    t.remote.set('A-1', task('A-1'))
    await t.watcher.check()
    t.remote.set('A-1', task('A-1', { updated: '2026-01-06T00:00:00Z', status: 'Done' }))
    await t.watcher.acceptOwn('a', 'A-1')
    const r = await t.watcher.check()
    expect(r.noticed).toEqual([])
    expect(t.watcher.changes()).toEqual([])
  })
})

describe('nextDelay', () => {
  const ctx: PollContext = {
    enabled: true,
    networkOff: false,
    hasAccounts: true,
    focused: true,
    visible: true,
    locked: false
  }
  it('is often when focused and rarely when visible without focus', () => {
    expect(nextDelay(ctx, 1000, 1000)).toBe(FOCUSED_EVERY_MS)
    expect(nextDelay({ ...ctx, focused: false }, 1000, 1000)).toBe(VISIBLE_EVERY_MS)
  })
  it('checks at once when never checked or overdue', () => {
    expect(nextDelay(ctx, undefined, 5)).toBe(0)
    expect(nextDelay(ctx, 0, 10 * VISIBLE_EVERY_MS)).toBe(0)
  })
  it('never polls while hidden, locked, switched off or offline', () => {
    expect(nextDelay({ ...ctx, visible: false, focused: false }, 0, 0)).toBeUndefined()
    expect(nextDelay({ ...ctx, locked: true }, 0, 0)).toBeUndefined()
    expect(nextDelay({ ...ctx, enabled: false }, 0, 0)).toBeUndefined()
    expect(nextDelay({ ...ctx, networkOff: true }, 0, 0)).toBeUndefined()
  })
  it('does not wake at all while there is no tracker account', () => {
    expect(nextDelay({ ...ctx, hasAccounts: false }, undefined, 0)).toBeUndefined()
  })
})

describe('seed', () => {
  it('lets the first change after a start be noticed with its comment', async () => {
    const started: StartedTask[] = [{ trackerId: 'a', key: 'A-1', dir: '/d' }]
    const t = setup({ started })
    const base = task('A-1')
    t.remote.set('A-1', base)
    t.watcher.seed(base)
    t.remote.set(
      'A-1',
      task('A-1', { updated: '2026-01-02T00:00:00Z', comments: [comment('Anna', '2026-01-02T00:00:00Z', 'new')] })
    )
    await t.watcher.check()
    const r = await t.watcher.check()
    expect(r.noticed).toEqual([])
    expect(t.watcher.changes()[0].comments[0].preview).toBe('new')
  })
})
