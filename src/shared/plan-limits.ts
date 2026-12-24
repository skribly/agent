/*
 * Subscription limits of Claude Code and Codex for the title bar: the shapes, the parsers of what each agent records,
 * and the small rules the renderer and the main process share. No Node and no Electron.
 *
 * - Claude Code reports its 5-hour and 7-day limits only to a status-line command, as rate_limits.five_hour and
 *   rate_limits.seven_day (used_percentage, resets_at in Unix seconds). The recorder the person can install writes
 *   exactly that object, with the time it was seen, to limits/claude.json in the app's data folder; parseClaudeRecord
 *   reads it back.
 * - Codex writes the same numbers its account query returns into every session file, as rate_limits with a primary and
 *   a secondary window (used_percent, window_minutes, resets_at in Unix seconds). parseCodexLimits reads one such
 *   object, so the app needs no extra process and no network.
 * - A window whose reset time has passed is dropped, since its number no longer holds; an agent with no window left
 *   is not shown. A record older than STALE_AFTER is kept but marked stale.
 * - limitPace compares the used share of a window with the share of its time that had passed when the number was
 *   recorded, so a stale record is judged by its own moment. Within PACE_MARGIN points it counts as even; a window
 *   without a reset time, or already full, has no pace.
 * - limitTone: from WARN_AT percent the window shows as a warning, at 100 as full.
 */

export type LimitAgent = 'claude' | 'codex'

export interface LimitWindow {
  id: string
  minutes: number
  usedPercent: number
  resetsAt?: number
}

export interface AgentLimits {
  agent: LimitAgent
  at: number
  stale: boolean
  windows: LimitWindow[]
  plan?: string
}

export interface PlanLimitsReport {
  agents: AgentLimits[]
}

export type RecorderStatus = 'installed' | 'none' | 'node-missing' | 'replaced'

export interface LimitsRecorderState {
  status: RecorderStatus
  settingsFile: string
  chained?: string
  nodeAvailable: boolean
}

export type RecorderAction = 'state' | 'install' | 'remove'

export interface LimitPace {
  state: 'ahead' | 'behind' | 'even'
  points: number
}

export const WARN_AT = 80
export const PACE_MARGIN = 5
export const STALE_AFTER = 6 * 60 * 60 * 1000
export const REFRESH_MS = 3 * 60 * 1000
export const CLAUDE_WINDOWS: ReadonlyArray<{ key: string; minutes: number }> = [
  { key: 'five_hour', minutes: 300 },
  { key: 'seven_day', minutes: 10_080 }
]

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

const percent = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(value, 0), 100) : undefined

const epochMs = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value * 1000) : undefined

const live = (w: LimitWindow, now: number): boolean => w.resetsAt === undefined || w.resetsAt > now

function finish(agent: LimitAgent, at: number, windows: LimitWindow[], now: number, plan?: string) {
  const open = windows.filter((w) => live(w, now))
  if (!open.length) return undefined
  const out: AgentLimits = { agent, at, stale: now - at > STALE_AFTER, windows: open }
  if (plan) out.plan = plan
  return out
}

export function parseClaudeRecord(value: unknown, now: number): AgentLimits | undefined {
  const rec = record(value)
  const limits = record(rec?.rate_limits)
  const at = typeof rec?.at === 'number' && Number.isFinite(rec.at) ? rec.at : undefined
  if (!limits || at === undefined) return undefined
  const windows: LimitWindow[] = []
  for (const { key, minutes } of CLAUDE_WINDOWS) {
    const w = record(limits[key])
    const used = percent(w?.used_percentage)
    if (used === undefined) continue
    windows.push({ id: key, minutes, usedPercent: used, resetsAt: epochMs(w?.resets_at) })
  }
  return finish('claude', at, windows, now)
}

export function parseCodexLimits(value: unknown, at: number, now: number): AgentLimits | undefined {
  const limits = record(value)
  if (!limits) return undefined
  const windows: LimitWindow[] = []
  for (const id of ['primary', 'secondary']) {
    const w = record(limits[id])
    const used = percent(w?.used_percent)
    const minutes = typeof w?.window_minutes === 'number' && w.window_minutes > 0 ? w.window_minutes : undefined
    if (used === undefined || minutes === undefined) continue
    windows.push({ id, minutes, usedPercent: used, resetsAt: epochMs(w?.resets_at) })
  }
  const plan =
    typeof limits.plan_type === 'string' && /^[\w-]{1,30}$/.test(limits.plan_type) ? limits.plan_type : undefined
  return finish('codex', at, windows, now, plan)
}

export const limitTone = (used: number): 'ok' | 'warn' | 'full' =>
  used >= 100 ? 'full' : used >= WARN_AT ? 'warn' : 'ok'

export function limitPace(w: LimitWindow, at: number): LimitPace | undefined {
  if (w.resetsAt === undefined || w.usedPercent >= 100) return undefined
  const left = (w.resetsAt - at) / (w.minutes * 60_000)
  if (left < 0 || left > 1.01) return undefined
  const points = Math.round(w.usedPercent - (1 - Math.min(left, 1)) * 100)
  const state = Math.abs(points) < PACE_MARGIN ? 'even' : points > 0 ? 'ahead' : 'behind'
  return { state, points: Math.abs(points) }
}

export function windowSpan(minutes: number): { n: number; unit: 'h' | 'd' } {
  if (minutes < 1440 || minutes % 1440) return { n: Math.max(1, Math.round(minutes / 60)), unit: 'h' }
  return { n: minutes / 1440, unit: 'd' }
}

export const highest = (agent: AgentLimits): number => Math.max(...agent.windows.map((w) => w.usedPercent))
