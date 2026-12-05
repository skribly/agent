/*
 * Pure helpers for named concurrency pools: each pool caps how many pipeline steps or runs work at once and lets the
 * rest wait in order. The start queue remains the unnamed default for background session starts; these pools extend
 * the same idea to named work such as builds. The main-process service holds the live slots; this file only parses
 * definitions and decides who may start, so it is easy to test.
 */
export const MAX_POOL_LIMIT = 16
export const DEFAULT_POOL_LIMIT = 4
export const MAX_POOL_NAME = 40
export const MAX_POOLS = 20

export interface ConcurrencyPool {
  name: string
  limit: number
}

export type PooledStatus = 'waiting' | 'running'

export interface PooledItem {
  id: string
  pool: string
  status: PooledStatus
}

export function parsePoolName(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const name = value.trim().replace(/\s+/g, ' ')
  if (!name || name.length > MAX_POOL_NAME) return
  return name
}

export function poolLimit(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_POOL_LIMIT, Math.max(1, Math.round(value)))
    : DEFAULT_POOL_LIMIT
}

export function parsePool(input: unknown): ConcurrencyPool | undefined {
  if (!input || typeof input !== 'object') return
  const row = input as { name?: unknown; limit?: unknown }
  const name = parsePoolName(row.name)
  if (!name) return
  return { name, limit: poolLimit(row.limit) }
}

export function parsePools(input: unknown): ConcurrencyPool[] {
  if (!Array.isArray(input)) return []
  const out: ConcurrencyPool[] = []
  const seen = new Set<string>()
  for (const item of input) {
    const pool = parsePool(item)
    if (!pool) continue
    const key = pool.name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(pool)
  }
  return out.slice(0, MAX_POOLS)
}

export function limitFor(name: string, pools: ConcurrencyPool[]): number {
  const key = name.toLowerCase()
  return pools.find((pool) => pool.name.toLowerCase() === key)?.limit ?? 1
}

export function nextInPools(items: PooledItem[], pools: ConcurrencyPool[]): string[] {
  const running = new Map<string, number>()
  for (const item of items) {
    if (item.status !== 'running') continue
    const key = item.pool.toLowerCase()
    running.set(key, (running.get(key) || 0) + 1)
  }
  const started = new Map<string, number>()
  const ids: string[] = []
  for (const item of items) {
    if (item.status !== 'waiting') continue
    const key = item.pool.toLowerCase()
    const used = (running.get(key) || 0) + (started.get(key) || 0)
    if (used >= limitFor(item.pool, pools)) continue
    started.set(key, (started.get(key) || 0) + 1)
    ids.push(item.id)
  }
  return ids
}
