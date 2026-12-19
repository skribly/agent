/*
 * Watches pull requests from a session: polls GitHub through `gh` only while a
 * window is open, with no webhooks, and stops on merge, close, or a quiet streak.
 * A poll applies its answer to the watch as it is when the answer comes, so a
 * watch stopped while `gh` was still answering stays stopped.
 */
import { randomUUID } from 'node:crypto'
import { BrowserWindow, app } from 'electron'
import { emit } from '../bus'
import { isNetworkSwitchOn } from './network'
import { ghPrSnapshot } from './github'
import {
  PR_WATCH_POLL_MS,
  appHasOpenWindow,
  nextQuiet,
  parsePrRef,
  prFingerprint,
  prWatchNotice,
  prWatchStopReason,
  type PrWatch,
  type PrWatchSnapshot
} from '@shared/pr-watch'

const watches = new Map<string, PrWatch>()
let timer: NodeJS.Timeout | undefined
let ticking = false
let wired = false

function windowsOpen(): boolean {
  return appHasOpenWindow(
    BrowserWindow.getAllWindows().map((w) => ({
      destroyed: w.isDestroyed(),
      visible: !w.isDestroyed() && w.isVisible(),
      minimized: !w.isDestroyed() && w.isMinimized()
    }))
  )
}

function emitUpdate(watch: PrWatch, snapshot: PrWatchSnapshot, notice: string): void {
  emit('pr-watch:update', { watch, notice })
  if (!watch.chatId) return
  emit('chat:event', { chatId: watch.chatId, event: { t: 'tool', name: 'PR', detail: notice } })
}

async function tickOne(watch: PrWatch): Promise<void> {
  if (watch.stopped) return
  const snapshot = await ghPrSnapshot(watch.projectId, String(watch.number))
  const current = watches.get(watch.id)
  if (!current || current.stopped) return
  watch = current
  const previous = prFingerprint(watch)
  const quiet = nextQuiet(previous, snapshot, watch.quiet)
  const stopped = prWatchStopReason(snapshot, quiet)
  const next: PrWatch = {
    ...watch,
    title: snapshot.title,
    state: snapshot.state,
    url: snapshot.url,
    updatedAt: snapshot.updatedAt,
    quiet,
    ...(stopped ? { stopped } : { stopped: undefined })
  }
  if (stopped) next.stopped = stopped
  else delete next.stopped
  watches.set(watch.id, next)
  if (stopped || previous !== prFingerprint(snapshot)) emitUpdate(next, snapshot, prWatchNotice(snapshot, stopped))
}

async function tick(): Promise<void> {
  if (ticking) return
  if (!windowsOpen() || isNetworkSwitchOn()) return
  ticking = true
  try {
    const active = Array.from(watches.values()).filter((w) => !w.stopped)
    await Promise.all(active.map((watch) => tickOne(watch).catch(() => undefined)))
  } finally {
    ticking = false
  }
}

function schedule(): void {
  if (timer) return
  timer = setInterval(() => {
    void tick()
  }, PR_WATCH_POLL_MS)
}

function wire(): void {
  if (wired) return
  wired = true
  app.on('browser-window-created', (_event, win) => {
    win.on('show', () => void tick())
    win.on('restore', () => void tick())
  })
}

export function startPrWatcher(): void {
  wire()
  schedule()
}

export function stopPrWatcher(): void {
  if (timer) clearInterval(timer)
  timer = undefined
}

export async function prWatchStart(opts: { projectId: string; ref: string; chatId?: string }): Promise<PrWatch> {
  const ref = opts && typeof opts === 'object' && typeof opts.ref === 'string' ? parsePrRef(opts.ref) : undefined
  if (!ref) throw new Error('Niepoprawny numer albo odnośnik pull requesta.')
  if (typeof opts.projectId !== 'string' || !opts.projectId.trim()) throw new Error('Brak projektu.')
  const snapshot = await ghPrSnapshot(opts.projectId, ref)
  const existing = [...watches.values()].find(
    (w) => !w.stopped && w.projectId === opts.projectId && w.number === snapshot.number && w.chatId === opts.chatId
  )
  if (existing) return existing
  const watch: PrWatch = {
    id: `prw-${randomUUID()}`,
    projectId: opts.projectId,
    number: snapshot.number,
    title: snapshot.title,
    state: snapshot.state,
    url: snapshot.url,
    quiet: 0,
    ...(snapshot.updatedAt ? { updatedAt: snapshot.updatedAt } : {}),
    ...(opts.chatId ? { chatId: opts.chatId } : {})
  }
  const stopped = prWatchStopReason(snapshot, 0)
  if (stopped) watch.stopped = stopped
  watches.set(watch.id, watch)
  emitUpdate(watch, snapshot, prWatchNotice(snapshot, stopped))
  schedule()
  return watch
}

export function prWatchStop(id: string): void {
  const watch = watches.get(id)
  if (!watch || watch.stopped) return
  watch.stopped = 'quiet'
  watches.set(id, watch)
}

export function prWatchList(chatId?: string): PrWatch[] {
  const all = [...watches.values()].filter((w) => !w.stopped)
  return chatId ? all.filter((w) => w.chatId === chatId) : all
}
