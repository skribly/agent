/*
 * Reads from the bottom of an agent's screen that it stopped on a usage limit, and when the limit resets. Claude Code
 * writes "5-hour limit reached ∙ resets 3pm", "Claude usage limit reached. Your limit will reset at 3pm (Europe/Warsaw)"
 * or, in older builds, "Claude AI usage limit reached|1751234400" with the reset as Unix seconds; Codex writes "You've
 * hit your usage limit … try again at 3:05 PM" or "try again in 2 hours". Only the last lines count, so a limit that
 * scrolled away or a sentence quoted higher up in the conversation is not reported. The reset is kept as the agent
 * wrote it (resets) or as a time (at) for the epoch form; neither is guessed when the screen does not say. resetTime
 * turns the agent's words into a moment (until): a clock time is the next one in the named time zone (or the computer's),
 * "2 hours" counts from when the limit was seen, and words it does not know give no moment, so the app never plans a
 * return on a guess. armed says that the person asked to continue the session after the reset.
 */
import type { AgentId } from './types'

export interface UsageLimit {
  resets?: string
  at?: number
  until?: number
  armed?: boolean
}

export const RESUME_TEXT = 'Continue where you left off.'
export const RESUME_MARGIN_MS = 60_000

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

const MINUTE = 60_000
const UNIT_MS: Record<string, number> = { d: 24 * 60 * MINUTE, h: 60 * MINUTE, m: MINUTE }
const DURATION = /^(?:in\s+)?((?:\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m)\b[\s,]*(?:and\s+)?)+)$/i
const CLOCK =
  /^(?:(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2}),?\s+)?(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*\(([\w+/-]+)\))?$/i
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const LOOK_AHEAD_DAYS = 8

function wallClock(time: number, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric'
  }).formatToParts(time)
  const part = (type: string): number => Number(parts.find((p) => p.type === type)?.value)
  return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'))
}

function fromWall(wall: number, timeZone?: string): number {
  const first = wall - (wallClock(wall, timeZone) - wall)
  return first - (wallClock(first, timeZone) - wall)
}

function clockTime(match: RegExpExecArray, now: number): number | undefined {
  const [, weekday, month, date, hours, minutes = '0', half, zone] = match
  if (!half && !match[5]) return undefined
  const hour = half ? (Number(hours) % 12) + (half.toLowerCase() === 'pm' ? 12 : 0) : Number(hours)
  if (hour > 23 || Number(minutes) > 59 || (half && (Number(hours) < 1 || Number(hours) > 12))) return undefined
  const today = new Date(wallClock(now, zone))
  for (let ahead = 0; ahead <= LOOK_AHEAD_DAYS; ahead++) {
    const wall = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + ahead, hour, Number(minutes))
    )
    if (weekday && DAYS[wall.getUTCDay()] !== weekday.toLowerCase()) continue
    if (month && (MONTHS[wall.getUTCMonth()] !== month.toLowerCase() || wall.getUTCDate() !== Number(date))) continue
    const time = fromWall(wall.getTime(), zone)
    if (time > now) return time
  }
  return undefined
}

export function resetTime(limit: UsageLimit, now: number): number | undefined {
  if (limit.at) return limit.at
  const text = limit.resets?.trim()
  if (!text) return undefined
  const duration = DURATION.exec(text)?.[1]
  if (duration) {
    const total = [...duration.matchAll(/(\d+)\s*([dhm])/gi)].reduce(
      (sum, [, n, unit]) => sum + Number(n) * (UNIT_MS[(unit ?? '').toLowerCase()] ?? 0),
      0
    )
    return total > 0 && total <= LOOK_AHEAD_DAYS * 24 * 60 * MINUTE ? now + total : undefined
  }
  const clock = CLOCK.exec(text)
  if (!clock) return undefined
  try {
    return clockTime(clock, now)
  } catch {
    return undefined
  }
}
