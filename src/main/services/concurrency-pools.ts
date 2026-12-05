/*
 * Live slots for named concurrency pools. Pipeline steps and whole runs call acquire before they work and release
 * when they finish; if the cap is already full, the caller waits in order. State is in memory only, like in-flight
 * pipeline runs, so a process restart drops the queue. pipelineStop cancels waiters for that run so a stopped run
 * does not hold a place forever.
 */
import { limitFor, parsePoolName, parsePools } from '@shared/concurrency-pools'
import { getSettings } from './settings'

interface Waiter {
  pool: string
  id: string
  resolve: (got: boolean) => void
}

const held = new Map<string, Set<string>>()
const waiters: Waiter[] = []

const defs = () => parsePools(getSettings().concurrencyPools)

const keyOf = (pool: string): string => pool.toLowerCase()

const heldCount = (pool: string): number => held.get(keyOf(pool))?.size ?? 0

function hold(pool: string, id: string): void {
  const key = keyOf(pool)
  const set = held.get(key) ?? new Set<string>()
  set.add(id)
  held.set(key, set)
}

function pump(pool: string): void {
  const key = keyOf(pool)
  while (heldCount(pool) < limitFor(pool, defs())) {
    const index = waiters.findIndex((w) => w.pool === key)
    if (index < 0) return
    const waiter = waiters.splice(index, 1)[0]
    if (!waiter) return
    hold(waiter.pool, waiter.id)
    waiter.resolve(true)
  }
}

export function acquirePool(pool: string | undefined, id: string, signal?: AbortSignal): Promise<boolean> {
  const name = parsePoolName(pool)
  if (!name) return Promise.resolve(true)
  if (signal?.aborted) return Promise.resolve(false)
  if (heldCount(name) < limitFor(name, defs()) && !waiters.some((w) => w.pool === keyOf(name))) {
    hold(name, id)
    return Promise.resolve(true)
  }
  return new Promise((resolve) => {
    const waiter: Waiter = { pool: keyOf(name), id, resolve }
    const onAbort = (): void => {
      const index = waiters.indexOf(waiter)
      if (index >= 0) waiters.splice(index, 1)
      resolve(false)
    }
    if (signal) {
      if (signal.aborted) {
        resolve(false)
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    waiter.resolve = (got) => {
      if (signal) signal.removeEventListener('abort', onAbort)
      resolve(got)
    }
    waiters.push(waiter)
  })
}

export function releasePool(pool: string | undefined, id: string): void {
  const name = parsePoolName(pool)
  if (!name) return
  const set = held.get(keyOf(name))
  if (!set) return
  set.delete(id)
  if (set.size === 0) held.delete(keyOf(name))
  pump(name)
}

export function cancelPoolWaiters(runId: string): void {
  const prefix = `${runId}:`
  const left: Waiter[] = []
  for (const waiter of waiters) {
    if (waiter.id === runId || waiter.id.startsWith(prefix)) waiter.resolve(false)
    else left.push(waiter)
  }
  waiters.length = 0
  waiters.push(...left)
  for (const [key, set] of held.entries()) {
    for (const id of set) {
      if (id === runId || id.startsWith(prefix)) set.delete(id)
    }
    if (set.size === 0) held.delete(key)
    else pump(key)
  }
}
