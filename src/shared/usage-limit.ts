/*
 * Reads from the bottom of an agent's screen that it stopped on a usage limit, and when the limit resets. Claude Code
 * writes "5-hour limit reached ∙ resets 3pm", "Claude usage limit reached. Your limit will reset at 3pm (Europe/Warsaw)"
 * or, in older builds, "Claude AI usage limit reached|1751234400" with the reset as Unix seconds; Codex writes "You've
 * hit your usage limit … try again at 3:05 PM" or "try again in 2 hours". Only the last lines count, so a limit that
 * scrolled away or a sentence quoted higher up in the conversation is not reported. The reset is kept as the agent
 * wrote it (resets) or as a time (at) for the epoch form; neither is guessed when the screen does not say.
 */
import type { AgentId } from './types'

export interface UsageLimit {
  resets?: string
  at?: number
}

const LIMIT_AGENTS: ReadonlySet<AgentId> = new Set<AgentId>(['claude', 'codex'])
const BOTTOM = 15
const REACHED = /(?:usage|5-hour|weekly|session|opus) limit reached|hit your (?:usage )?limit/i
const EPOCH = /usage limit reached\|(\d{10})\b/i
const RESET =
  /(?:will reset at|resets? at|resets|try again (?:at|in))[^\S\n]+([^.∙·|\n]*?\d[^.∙·|\n]*?)(?:[^\S\n]*[.∙·|\n]|[^\S\n]{2,}|$)/i

const clean = (line: string): string => line.replace(/[│┃║╭╮╰╯─━]/g, ' ').trim()

export function parseUsageLimit(lines: readonly string[], agent?: AgentId): UsageLimit | undefined {
  if (!agent || !LIMIT_AGENTS.has(agent)) return undefined
  const bottom = lines.slice(-BOTTOM).map(clean).filter(Boolean)
  const index = bottom.findLastIndex((line) => REACHED.test(line))
  if (index < 0) return undefined
  const text = bottom.slice(index, index + 3).join('\n')
  const epoch = EPOCH.exec(text)
  if (epoch) return { at: Number(epoch[1]) * 1000 }
  const reset = RESET.exec(text)?.[1]?.trim()
  return reset ? { resets: reset } : {}
}

export const sameLimit = (a?: UsageLimit, b?: UsageLimit): boolean =>
  a?.resets === b?.resets && a?.at === b?.at && !a === !b
