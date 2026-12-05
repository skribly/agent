/*
 * Matches agent slash commands and formats durations and token counts.
 * It is used by session and agent interfaces to search commands and display usage values.
 */

import type { AgentCommand } from '@shared/types'

export function matchCommands(commands: AgentCommand[], query: string): AgentCommand[] {
  const q = query.toLowerCase()
  const rank = (c: AgentCommand) => {
    const name = c.name.toLowerCase()
    return name.startsWith(q)
      ? 0
      : (name.split(':').pop() ?? '').startsWith(q)
        ? 1
        : name.includes(q)
          ? 2
          : (c.description || '').toLowerCase().includes(q)
            ? 3
            : 9
  }
  return commands
    .map((c, i) => ({ c, i, r: rank(c) }))
    .filter((x) => x.r < 9)
    .toSorted((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.c)
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : m ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`
}

export const formatTokens = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)
