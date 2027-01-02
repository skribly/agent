/*
 * The pure part of the background start queue: which waiting items may start now, given the limit of concurrent
 * starts. Items held by the limit brake stay waiting and are skipped so jobs for other agents behind them still start.
 * The main-process service keeps the state and runs the jobs; this file only decides, so it is easy to test.
 */
import type { QueueItem } from './types'

export const MAX_QUEUE_LIMIT = 6
export const DEFAULT_QUEUE_LIMIT = 2

export const queueLimit = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_QUEUE_LIMIT, Math.max(1, Math.round(value)))
    : DEFAULT_QUEUE_LIMIT

export function nextToStart(items: QueueItem[], limit: number): string[] {
  const running = items.filter((i) => i.status === 'starting').length
  const free = Math.max(0, queueLimit(limit) - running)
  return items
    .filter((i) => i.status === 'waiting' && !i.hold)
    .slice(0, free)
    .map((i) => i.id)
}

export function trimFinished(items: QueueItem[], keep = 20): QueueItem[] {
  const finished = items.filter((i) => i.status === 'done' || i.status === 'failed')
  const drop = new Set(finished.slice(0, Math.max(0, finished.length - keep)).map((i) => i.id))
  return items.filter((i) => !drop.has(i.id))
}
