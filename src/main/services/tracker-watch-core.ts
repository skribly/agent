/*
 * The logic of the tracker watcher, with its storage and its tracker calls passed in, so a test runs it without
 * Electron, files or a network.
 *
 * One check asks every account for the tasks assigned to me, and only those changed since the last check where the
 * tracker's API allows it (the account keeps its own "checked at" time; the first check reads the whole list and only
 * records it). A started task that is not on that list is read one by one, slowly. A changed task is read in full and
 * compared with its snapshot (@shared/ticket-diff): changes written by the person themself are skipped, the file of a
 * started task is rewritten, the task gets a "changed in tracker" flag and the caller is told what to notify. The flag
 * and the app's "seen up to" marker are cleared by markSeen() when the person opens the task; the agent's marker lives
 * in the task folder and is not touched here. An account that fails is left alone for a growing time (backoff) and
 * the others go on; a switched-off network is not counted as a failure. nextDelay() is the whole polling budget: often
 * while a window is focused, rarely while one is visible but not focused, never while every window is hidden or
 * minimised, the screen is locked, or the watcher or the network is switched off. Nothing here keeps a timer.
 */
import type { Task, TrackerAccount, TrackerChange } from '@shared/types'
import {
  diffTicket,
  markerOf,
  newSince,
  snapshotOf,
  type Marker,
  type TicketChange,
  type TicketSnapshot
} from '@shared/ticket-diff'

export interface WatchedTask {
  snapshot: TicketSnapshot
  appSeen?: Marker
  changed?: TrackerChange
  polledAt: number
}

export interface WatchAccount {
  me?: string[]
  checkedAt?: string
  failures?: number
  retryAt?: number
}

export interface WatchState {
  accounts: Record<string, WatchAccount>
  tasks: Record<string, WatchedTask>
}

export interface WatchClient {
  whoami(): Promise<string>
  mine(since?: string): Promise<Task[]>
  get(key: string): Promise<Task>
}

export interface StartedTask {
  trackerId: string
  key: string
  dir: string
}

export interface WatchDeps {
  accounts(): TrackerAccount[]
  client(id: string): Promise<WatchClient>
  started(): StartedTask[]
  load(): WatchState
  save(state: WatchState): void
  now(): number
  writeStarted(started: StartedTask, task: Task): void
  isOff(error: unknown): boolean
}

export interface Noticed {
  task: Task
  change: TicketChange
}

export interface CheckResult {
  noticed: Noticed[]
  changed: boolean
}

export const SLOW_GET_MS = 5 * 60_000
export const MAX_DETAIL_PER_CHECK = 12
export const MAX_SLOW_PER_CHECK = 5
export const OVERLAP_MS = 60_000
export const BACKOFF_BASE_MS = 60_000
export const BACKOFF_MAX_MS = 30 * 60_000
export const FOCUSED_EVERY_MS = 30_000
export const VISIBLE_EVERY_MS = 5 * 60_000
const PREVIEW = 280
const KEEP_COMMENTS = 20

export interface PollContext {
  enabled: boolean
  networkOff: boolean
  hasAccounts: boolean
  focused: boolean
  visible: boolean
  locked: boolean
}

export function nextDelay(ctx: PollContext, lastAt: number | undefined, now: number): number | undefined {
  if (!ctx.enabled || ctx.networkOff || ctx.locked || !ctx.visible) return undefined
  const every = ctx.focused ? FOCUSED_EVERY_MS : VISIBLE_EVERY_MS
  if (!ctx.hasAccounts) return undefined
  return lastAt === undefined ? 0 : Math.max(0, lastAt + every - now)
}

export const emptyState = (): WatchState => ({ accounts: {}, tasks: {} })

export const taskKey = (trackerId: string, key: string): string => `${trackerId}:${key}`

export const backoffMs = (failures: number): number =>
  Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, failures - 1))

const preview = (text: string): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > PREVIEW ? `${flat.slice(0, PREVIEW - 1)}…` : flat
}

function flagFor(
  w: WatchedTask | undefined,
  trackerId: string,
  task: Task,
  me: string[],
  now: number,
  generic: boolean,
  status?: { from: string; to: string }
): TrackerChange | undefined {
  const seen = newSince(w?.appSeen, task, me)
  const keep = generic || w?.changed?.generic
  if (!seen.any && !keep) return undefined
  return {
    trackerId,
    key: task.key,
    at: new Date(now).toISOString(),
    comments: seen.comments
      .slice(-KEEP_COMMENTS)
      .map((c) => ({ author: c.author, date: c.date, preview: preview(c.body) })),
    descriptionChanged: seen.descriptionChanged,
    ...(seen.statusChanged || status ? { statusChanged: seen.statusChanged ?? status } : {}),
    ...(keep ? { generic: true } : {})
  }
}

export function createWatcher(deps: WatchDeps) {
  let state: WatchState | undefined
  const read = (): WatchState => (state ??= { ...emptyState(), ...deps.load() })
  const write = () => deps.save(read())

  async function identity(id: string, account: TrackerAccount, c: WatchClient): Promise<string[]> {
    const entry = (read().accounts[id] ??= {})
    if (entry.me) return entry.me
    const names = [account.user, await c.whoami().catch(() => '')].filter((n): n is string => Boolean(n))
    entry.me = names
    return names
  }

  function absorb(
    account: TrackerAccount,
    full: Task,
    started: StartedTask | undefined,
    me: string[],
    result: CheckResult
  ): void {
    const s = read()
    const k = taskKey(account.id, full.key)
    const w = s.tasks[k]
    const now = deps.now()
    const next = snapshotOf(full)
    if (!w) {
      s.tasks[k] = { snapshot: next, appSeen: markerOf(next), polledAt: now }
      return
    }
    const change = diffTicket(w.snapshot, full, me)
    const generic = change.changed && !w.snapshot.detailed
    const appSeen = w.snapshot.detailed ? (w.appSeen ?? markerOf(w.snapshot)) : markerOf(next)
    w.snapshot = next
    w.polledAt = now
    w.appSeen = appSeen
    if (!change.changed) return
    if (started) deps.writeStarted(started, full)
    const flag = flagFor(w, account.id, full, me, now, generic, change.statusChanged)
    if (flag) w.changed = flag
    result.noticed.push({ task: full, change })
    result.changed = true
  }

  async function checkAccount(account: TrackerAccount, result: CheckResult): Promise<void> {
    const s = read()
    const entry = (s.accounts[account.id] ??= {})
    if (entry.retryAt && entry.retryAt > deps.now()) return
    try {
      const c = await deps.client(account.id)
      const me = await identity(account.id, account, c)
      const startedAt = deps.now()
      const list = await c.mine(entry.checkedAt)
      const mine = list.filter((t) => t.trackerId === account.id || !t.trackerId)
      const started = deps.started().filter((t) => t.trackerId === account.id)
      const startedKey = new Map(started.map((t) => [t.key, t]))
      let details = 0
      for (const t of mine) {
        const w = s.tasks[taskKey(account.id, t.key)]
        if (w && w.snapshot.updated === t.updated && w.snapshot.status === t.status) continue
        if (!w && !startedKey.has(t.key)) {
          const light = snapshotOf({ ...t, description: undefined, comments: undefined })
          s.tasks[taskKey(account.id, t.key)] = { snapshot: light, appSeen: markerOf(light), polledAt: deps.now() }
          continue
        }
        if (details++ >= MAX_DETAIL_PER_CHECK) continue
        absorb(account, await c.get(t.key), startedKey.get(t.key), me, result)
      }
      const onList = new Set(mine.map((t) => t.key))
      let slow = 0
      for (const t of started) {
        if (onList.has(t.key)) continue
        const w = s.tasks[taskKey(account.id, t.key)]
        if (w && deps.now() - w.polledAt < SLOW_GET_MS) continue
        if (slow++ >= MAX_SLOW_PER_CHECK) break
        try {
          absorb(account, await c.get(t.key), t, me, result)
        } catch (error) {
          if (deps.isOff(error)) throw error
          if (w) w.polledAt = deps.now()
        }
      }
      entry.checkedAt = new Date(startedAt - OVERLAP_MS).toISOString()
      entry.failures = 0
      entry.retryAt = undefined
    } catch (error) {
      if (deps.isOff(error)) return
      entry.failures = (entry.failures ?? 0) + 1
      entry.retryAt = deps.now() + backoffMs(entry.failures)
    }
  }

  return {
    async check(): Promise<CheckResult> {
      const result: CheckResult = { noticed: [], changed: false }
      const accounts = deps.accounts().filter((a) => a.hasSecret)
      for (const account of accounts) await checkAccount(account, result)
      const live = new Set(accounts.map((a) => a.id))
      const s = read()
      for (const k of Object.keys(s.tasks)) if (!live.has(k.slice(0, k.indexOf(':')))) delete s.tasks[k]
      for (const id of Object.keys(s.accounts)) if (!live.has(id)) delete s.accounts[id]
      write()
      return result
    },
    changes(): TrackerChange[] {
      return Object.values(read().tasks)
        .map((w) => w.changed)
        .filter((c): c is TrackerChange => Boolean(c))
        .toSorted((a, b) => b.at.localeCompare(a.at))
    },
    markSeen(trackerId: string, key: string): boolean {
      const w = read().tasks[taskKey(trackerId, key)]
      if (!w) return false
      const had = Boolean(w.changed)
      w.changed = undefined
      w.appSeen = markerOf(w.snapshot)
      if (had) write()
      return had
    },
    async acceptOwn(trackerId: string, key: string): Promise<void> {
      const w = read().tasks[taskKey(trackerId, key)]
      if (!w) return
      const full = await (await deps.client(trackerId)).get(key)
      w.snapshot = snapshotOf(full)
      w.polledAt = deps.now()
      if (!w.changed) w.appSeen = markerOf(w.snapshot)
      write()
    },
    seed(task: Task): void {
      const s = read()
      const k = taskKey(task.trackerId, task.key)
      const snapshot = snapshotOf(task)
      const w = s.tasks[k]
      if (w) w.snapshot = snapshot
      else s.tasks[k] = { snapshot, appSeen: markerOf(snapshot), polledAt: deps.now() }
      write()
    },
    me(trackerId: string): string[] {
      return read().accounts[trackerId]?.me ?? []
    },
    reset(): void {
      state = undefined
    }
  }
}
