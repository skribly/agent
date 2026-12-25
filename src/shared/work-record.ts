/*
 * The work record an agent session sends to Skribly Tracker (CR-M0-7, core ADR 0072): pure functions, tested without the
 * app. The bodies match the inputs of core's `src/contracts/work-records.ts`.
 *
 * - `usageSince` says what a conversation used since the numbers sent before, per model: the agent's own token counts, a
 *   difference of two totals, never a guess. A total that fell (a history file was deleted) sends nothing, and
 *   `highestUse` keeps the larger total as what was sent, so tokens never count twice when the file comes back.
 * - `usageBody` prices such a difference. A project says how its agents are paid for: a subscription never carries an
 *   amount, and neither does an agent the person marked as a plan in Settings. With a paid API the amount is the price
 *   table applied to the counts, with the day the prices were checked; a model without a price, a kind of token without
 *   one and Copilot, which is billed by requests, carry null.
 * - `approvalBody` is an answer given with the app's own buttons. An answer typed into the terminal is not known here. The
 *   command comes from the rows of a terminal, so a key can be broken over some of them or cut at the end: a command with
 *   a key, a token or an e-mail address in it, looked for in the text and in every run of neighbouring rows joined
 *   together, is replaced by dots as a whole, and so are a command and a question that were not read whole. What is left
 *   goes out only in its shape (command-shape.ts): known programs, subcommands, option names and words of a question.
 */
import { findPrice, rowCost, type PricedModel } from './cost'
import type { Approval, ApprovalKind } from './approval'
import { commandShape, questionShape } from './command-shape'
import { privateRanges } from './private-text'
import type { UsageAgent, UsageCounts, UsageExtra } from './types'
import { emptyCounts, USAGE_KINDS } from './usage'

export const WORK_RECORD_MODES = ['off', 'api', 'subscription'] as const
export type WorkRecordMode = (typeof WORK_RECORD_MODES)[number]

export const isWorkRecordMode = (value: unknown): value is WorkRecordMode =>
  WORK_RECORD_MODES.some((mode) => mode === value)

export type ModelUse = UsageCounts & UsageExtra
export type SessionUse = Record<string, ModelUse>

export interface UsageBody {
  source: 'api' | 'subscription'
  model: string
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_write_tokens: number
  amount: { micros: number; currency: 'USD'; prices_of: string } | null
  at: string
}

export interface ApprovalBody {
  asked: string
  answer: 'allowed' | 'denied'
  answered_by: { type: 'person' }
  at: string
}

export interface RulesBody {
  name: string
  version: string
  sha256: string
  at: string
}

export const MODEL_MAX = 200
export const ASKED_MAX = 2000
export const HIDDEN = '••••'

const less = (now = 0, before = 0): number => Math.max(0, now - before)

function countsSince(now: UsageCounts, before: UsageCounts = emptyCounts()): UsageCounts {
  const out = emptyCounts()
  for (const kind of USAGE_KINDS) out[kind] = less(now[kind], before[kind])
  return out
}

export function usageSince(now: SessionUse, before: SessionUse): Array<{ model: string; use: ModelUse }> {
  return Object.entries(now).flatMap(([model, total]) => {
    const old = before[model]
    const use: ModelUse = countsSince(total, old)
    if (USAGE_KINDS.every((kind) => use[kind] === 0)) return []
    if (total.write1h) use.write1h = less(total.write1h, old?.write1h)
    if (total.long) use.long = countsSince(total.long, old?.long)
    if (total.long1h) use.long1h = less(total.long1h, old?.long1h)
    return [{ model, use }]
  })
}

function most(a: UsageCounts = emptyCounts(), b: UsageCounts = emptyCounts()): UsageCounts {
  const out = emptyCounts()
  for (const kind of USAGE_KINDS) out[kind] = Math.max(a[kind], b[kind])
  return out
}

export function highestUse(now: SessionUse, before: SessionUse): SessionUse {
  return Object.fromEntries(
    [...new Set([...Object.keys(before), ...Object.keys(now)])].map((model): [string, ModelUse] => {
      const [a, b] = [now[model], before[model]]
      const long = a?.long || b?.long
      return [
        model,
        {
          ...most(a, b),
          write1h: Math.max(a?.write1h ?? 0, b?.write1h ?? 0),
          long1h: Math.max(a?.long1h ?? 0, b?.long1h ?? 0),
          ...(long ? { long: most(a?.long, b?.long) } : {})
        }
      ]
    })
  )
}

function amountOf(
  agent: UsageAgent,
  model: string,
  use: ModelUse,
  prices: readonly PricedModel[],
  today: string
): UsageBody['amount'] {
  const entry = agent === 'copilot' ? undefined : findPrice(model, prices)
  if (!entry) return null
  const cost = rowCost(use, agent, model, prices)
  if (cost.missing.length > 0) return null
  const own = entry.user.length > 0 || entry.added
  return { micros: Math.round(cost.total * 1_000_000), currency: 'USD', prices_of: own ? today : entry.checked }
}

export function usageBody(
  input: { agent: UsageAgent; model: string; use: ModelUse; paid: 'api' | 'subscription'; at: Date },
  prices: readonly PricedModel[]
): UsageBody {
  const { agent, model, use, paid, at } = input
  return {
    source: paid,
    model: model.slice(0, MODEL_MAX),
    input_tokens: use.input,
    output_tokens: use.output,
    cache_read_tokens: use.cacheRead,
    cache_write_tokens: use.cacheWrite,
    amount: paid === 'subscription' ? null : amountOf(agent, model, use, prices, at.toISOString().slice(0, 10)),
    at: at.toISOString()
  }
}

const isPrivate = (text: string): boolean => privateRanges(text).length > 0

function commandToSend({ complete }: Approval, command: string): string {
  if (!complete) return HIDDEN
  const rows = command.split('\n')
  const runs = rows.flatMap((_, from) => rows.slice(from).map((_row, more) => rows.slice(from, from + more + 1)))
  const joined = runs.flatMap((run) => [run.join(''), run.map((row) => row.trim()).join('')])
  return [command, ...joined].some(isPrivate) ? HIDDEN : commandShape(command)
}

export function approvalBody(approval: Approval, kind: ApprovalKind, at: Date): ApprovalBody {
  const question = !approval.questionWhole || isPrivate(approval.question) ? HIDDEN : questionShape(approval.question)
  const asked = approval.command ? `${question}\n${commandToSend(approval, approval.command)}` : question
  return {
    asked: asked.slice(0, ASKED_MAX),
    answer: kind === 'no' ? 'denied' : 'allowed',
    answered_by: { type: 'person' },
    at: at.toISOString()
  }
}
