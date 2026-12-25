/*
 * The per-task token view: the agent sessions that belong to one task, each with its tokens by model, the effort the
 * app started it with, and the size of its current conversation, plus the advice to start fresh from the state file.
 *
 * - Sessions are linked to the task by shared/recent-work.ts (the app's ledger of terminals started from the task, the
 *   task branch, the task key in the first line) and also when the session ran inside the task's worktree.
 * - The conversation size is the context of the newest message of the session (input, cache write and cache read
 *   tokens of that one message), not the sum over the session.
 * - Advice "fresh": the context is large (CONTEXT_LARGE) and the last message is older than BREAK_MINUTES, so the cache
 *   has gone cold and resuming pays for the whole context again; or the conversation is very long (CONTEXT_VERY_LONG
 *   tokens or MANY_MESSAGES messages) whatever the break.
 * Cost is not computed here: the renderer prices the per-model counts with the cost settings (shared/cost.ts).
 */
import type { AgentId, UsageCounts, UsageExtra } from './types'

export const CONTEXT_LARGE = 150_000
export const CONTEXT_VERY_LONG = 400_000
export const MANY_MESSAGES = 400
export const BREAK_MINUTES = 60

export interface SessionDetail {
  models: Record<string, UsageCounts & UsageExtra>
  lastTs: number
  context: number
  messages: number
}

export interface TaskSessionRow {
  agent: AgentId
  id: string
  startedAt: number
  endedAt: number
  title: string
  models: Array<{ model: string; counts: UsageCounts }>
  tokens: number
  effort?: string
  context?: number
  messages?: number
}

export type FreshReason = 'large-after-break' | 'very-long'

export interface TaskTokens {
  sessions: TaskSessionRow[]
  tokens: number
  advice?: { reason: FreshReason; sessionId: string }
}

export const sumCounts = (c: UsageCounts): number => c.input + c.output + c.cacheWrite + c.cacheRead

export const contextOf = (c: UsageCounts): number => c.input + c.cacheWrite + c.cacheRead

export function adviseFreshFor(
  session: Pick<TaskSessionRow, 'context' | 'messages' | 'endedAt'>,
  now: number
): FreshReason | undefined {
  const context = session.context ?? 0
  if (context >= CONTEXT_VERY_LONG || (session.messages ?? 0) >= MANY_MESSAGES) return 'very-long'
  if (context >= CONTEXT_LARGE && now - session.endedAt >= BREAK_MINUTES * 60_000) return 'large-after-break'
  return undefined
}

export function buildTaskTokens(
  sessions: ReadonlyArray<{
    agent: AgentId
    id: string
    startedAt: number
    endedAt: number
    title: string
    detail?: SessionDetail
    totals?: UsageCounts
    effort?: string
  }>,
  now: number
): TaskTokens {
  const rows = sessions
    .map((s): TaskSessionRow => {
      const models = Object.entries(s.detail?.models ?? {})
        .map(([model, counts]) => ({ model, counts }))
        .toSorted((a, b) => sumCounts(b.counts) - sumCounts(a.counts))
      const tokens = models.length
        ? models.reduce((n, m) => n + sumCounts(m.counts), 0)
        : s.totals
          ? sumCounts(s.totals)
          : 0
      return {
        agent: s.agent,
        id: s.id,
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        title: s.title,
        models,
        tokens,
        ...(s.effort ? { effort: s.effort } : {}),
        ...(s.detail ? { context: s.detail.context, messages: s.detail.messages } : {})
      }
    })
    .toSorted((a, b) => b.endedAt - a.endedAt)
  const newest = rows[0]
  const reason = newest ? adviseFreshFor(newest, now) : undefined
  return {
    sessions: rows,
    tokens: rows.reduce((n, r) => n + r.tokens, 0),
    ...(newest && reason ? { advice: { reason, sessionId: newest.id } } : {})
  }
}
