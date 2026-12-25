/*
 * Sends the work record of a pane's Tracker session (CR-M0-7, core ADR 0072): what the conversation used, the approvals
 * answered with the app's buttons and the project rules in force. The reporter (tracker-session-reporter.ts) calls it.
 *
 * - A project chooses it apart from the session reporting, off by default, together with how its agents are paid for, so
 *   nothing is sent and no price is claimed that nobody chose. The choice lives in `tracker-work-records.json`.
 * - The counts are the agent's own, read from its session file with the history consent of the person (usage.ts). Agents
 *   that keep no counts send none. Each report is the difference since the one before, by model. What a resumed
 *   conversation had used before the pane opened is the starting point and is never sent.
 * - Every entry has an Idempotency-Key. A usage that did not arrive is kept as it was and sent again before a new
 *   difference is taken, so nothing counts twice and nothing is lost while the app runs. After a refusal that can pass
 *   (no access, too many requests) it gets a new key, since the Tracker repeats the answer of a key it has seen; an
 *   entry the Tracker refuses for good is dropped, so it does not hold up the ones behind it.
 * - The text of an approval goes through the finder of private text first: keys, tokens and e-mail addresses are hidden.
 */
import { createHash } from 'node:crypto'
import type { Approval, ApprovalKind } from '@shared/approval'
import { usageRootsFor } from '@shared/history-consent'
import { privateRanges } from '@shared/private-text'
import type { AgentId, TerminalInfo, UsageAgent } from '@shared/types'
import {
  approvalBody,
  highestUse,
  isWorkRecordMode,
  type SessionUse,
  type UsageBody,
  usageBody,
  usageSince,
  type WorkRecordMode
} from '@shared/work-record'
import { readJson, writeJson } from '../store'
import { readInside } from './contained'
import { currentPrices } from './cost'
import { getHistoryConsent } from './history-consent'
import { getSettings } from './settings'
import { postTrackerRecord, TrackerRefusal, type TrackerSessionTarget } from './tracker-sessions'
import { usageSessionDetails } from './usage'

const FILE = 'tracker-work-records'
const RULES_FILE = 'AGENTS.md'
const RULES_LIMIT = 1_000_000
const HIDDEN = '••••'
const CAN_PASS: ReadonlySet<number> = new Set([401, 403, 408, 409, 425, 429])

export function workRecordMode(projectId: string): WorkRecordMode {
  const mode = readJson<Record<string, unknown>>(FILE, {})[projectId]
  return isWorkRecordMode(mode) ? mode : 'off'
}

export function setWorkRecordMode(projectId: string, mode: unknown): WorkRecordMode {
  const next = isWorkRecordMode(mode) ? mode : 'off'
  const { [projectId]: _old, ...others } = readJson<Record<string, unknown>>(FILE, {})
  writeJson(FILE, next === 'off' ? others : { ...others, [projectId]: next })
  return next
}

const COUNTED: Partial<Record<AgentId, UsageAgent>> = { claude: 'claude', codex: 'codex', copilot: 'copilot' }

async function usedBy(agent: UsageAgent, conversation: string): Promise<SessionUse> {
  const details = await usageSessionDetails(usageRootsFor(getHistoryConsent()))
  return details.get(`${agent}\u0000${conversation}`)?.models ?? {}
}

export function hidePrivate(text: string): string {
  let out = ''
  let at = 0
  for (const [start, end] of privateRanges(text)) {
    out += text.slice(at, start) + HIDDEN
    at = end
  }
  return out + text.slice(at)
}

export interface WorkRecordState {
  sent: Map<string, SessionUse>
  waiting: Array<{ key: string; body: UsageBody }>
  count: number
}

export const newWorkRecord = (): WorkRecordState => ({ sent: new Map(), waiting: [], count: 0 })

export async function startFrom(state: WorkRecordState, info: TerminalInfo): Promise<void> {
  const agent = info.agent && COUNTED[info.agent]
  if (!agent || !info.agentSession || workRecordMode(info.projectId ?? '') === 'off') return
  state.sent.set(info.agentSession, await usedBy(agent, info.agentSession))
}

export async function sendUsage(
  state: WorkRecordState,
  info: TerminalInfo,
  target: TrackerSessionTarget,
  session: string
): Promise<void> {
  const mode = workRecordMode(target.projectId)
  const agent = info.agent && COUNTED[info.agent]
  const conversation = info.agentSession
  if (mode === 'off' || !agent) return
  if (conversation) {
    const now = await usedBy(agent, conversation)
    const before = state.sent.get(conversation) ?? {}
    const settings = getSettings()
    const paid = mode === 'subscription' || settings.cost.plans[agent].on ? 'subscription' : 'api'
    const at = new Date()
    for (const { model, use } of usageSince(now, before)) {
      state.count += 1
      state.waiting.push({
        key: `${session}:usage:${state.count}`,
        body: usageBody({ agent, model, use, paid, at }, currentPrices(settings))
      })
    }
    state.sent.set(conversation, highestUse(now, before))
  }
  await sendWaiting(state, target, session)
}

async function sendWaiting(state: WorkRecordState, target: TrackerSessionTarget, session: string): Promise<void> {
  const next = state.waiting[0]
  if (!next) return
  try {
    await postTrackerRecord(target, session, 'usage', { ...next.body }, next.key)
  } catch (error) {
    const status = error instanceof TrackerRefusal ? error.status : 0
    if (status < 400 || status >= 500) throw error
    if (CAN_PASS.has(status)) {
      state.count += 1
      next.key = `${session}:usage:${state.count}`
      throw error
    }
  }
  state.waiting.shift()
  await sendWaiting(state, target, session)
}

export async function sendApproval(
  state: WorkRecordState,
  answered: { approval: Approval; kind: ApprovalKind; at: Date },
  target: TrackerSessionTarget,
  session: string
): Promise<void> {
  if (workRecordMode(target.projectId) === 'off') return
  state.count += 1
  const body = approvalBody(answered.approval, answered.kind, answered.at)
  const key = `${session}:approval:${state.count}`
  await postTrackerRecord(target, session, 'approvals', { ...body, asked: hidePrivate(body.asked) }, key)
}

export async function sendRules(projectPath: string, target: TrackerSessionTarget, session: string): Promise<void> {
  if (workRecordMode(target.projectId) === 'off') return
  const text = readInside(projectPath, [RULES_FILE], RULES_LIMIT)
  if (!text) return
  const sha256 = createHash('sha256').update(text).digest('hex')
  const body = { name: RULES_FILE, version: sha256.slice(0, 12), sha256, at: new Date().toISOString() }
  await postTrackerRecord(target, session, 'rules', body, `${session}:rules`)
}
