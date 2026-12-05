/*
 * When to offer compacting an agent session: the threshold of Settings → Agents in tokens of context and the check the
 * session bar runs. The offer shows only on an idle session (done or idle, never while it works, starts or asks) whose
 * context is at or above the threshold, and only for an agent that knows /compact (Claude Code, or any agent whose
 * command list names it). Zero turns the offer off; anything else is one of the fixed steps, the default 150,000.
 * With autoCompact on, the app compacts by itself when a Claude Code turn ends (working, then done or idle) at or above the
 * threshold, once per session until its context falls below the threshold again, and never on a hidden pane, a
 * usage-limit stop or while the person is typing in the pane. A known context window also counts as large at
 * 80% full, even when the token count is still under the threshold; compactAt 0 still turns every offer off.
 */
import type { AgentCommand, TerminalStatus } from './types'

export const COMPACT_STEPS = [0, 100_000, 150_000, 200_000, 300_000] as const
export const DEFAULT_COMPACT_AT = 150_000
export const COMPACT_WINDOW_PERCENT = 80

export const normalizeCompactAt = (value: unknown): number =>
  typeof value === 'number' && (COMPACT_STEPS as readonly number[]).includes(value) ? value : DEFAULT_COMPACT_AT

export const contextFill = (tokens?: number, window?: number): number | undefined =>
  tokens && window && window > 0 && tokens > 0 ? Math.round((tokens / window) * 100) : undefined

export function overCompactThreshold(tokens?: number, threshold?: number, window?: number): boolean {
  if (!threshold || !tokens || tokens <= 0) return false
  if (tokens >= threshold) return true
  const fill = contextFill(tokens, window)
  return fill !== undefined && fill >= COMPACT_WINDOW_PERCENT
}

export function offerCompact(input: {
  tokens?: number
  window?: number
  status: TerminalStatus
  threshold: number
  agent?: string
  commands?: readonly AgentCommand[]
}): boolean {
  if (!overCompactThreshold(input.tokens, input.threshold, input.window)) return false
  if (input.status !== 'idle' && input.status !== 'done') return false
  return input.agent === 'claude' || !!input.commands?.some((c) => c.name === 'compact')
}

export function autoCompactDue(input: {
  enabled: boolean
  threshold: number
  tokens?: number
  window?: number
  previous?: TerminalStatus
  status: TerminalStatus
  agent?: string
  hidden?: boolean
  limited?: boolean
  typing?: boolean
  sent: boolean
}): boolean {
  if (!input.enabled || !input.threshold || input.sent || input.hidden || input.limited || input.typing) return false
  if (input.previous !== 'working' || (input.status !== 'done' && input.status !== 'idle')) return false
  if (input.agent !== 'claude') return false
  return overCompactThreshold(input.tokens, input.threshold, input.window)
}
