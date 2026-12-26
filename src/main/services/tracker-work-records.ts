/*
 * Sends the work record of a pane's Tracker session (CR-M0-7, core ADR 0072): what the conversation used, the approvals
 * answered with the app's buttons and the project rules in force. The reporter (tracker-session-reporter.ts) calls it.
 *
 * - A project chooses it apart from the session reporting, off by default, together with how its agents are paid for, so
 *   nothing is sent and no price is claimed that nobody chose. The choice lives in `tracker-work-records.json`.
 * - The counts are the agent's own, read from its session file with the history consent of the person (usage.ts). Agents
 *   that keep no counts send none. Each report is the difference since the one before, by model. What a resumed
 *   conversation had used before the pane opened is the starting point and is never sent.
 * - Every entry has an Idempotency-Key and waits in the queue of its session. One that did not arrive is kept as it was
 *   and sent again, in order, with the next entry, after the next finished turn and at the end of the session, so nothing
 *   counts twice; what still waits when the session ends is lost. After a refusal that can pass (no access, too many
 *   requests) it gets a new key, since the Tracker repeats the answer of a key it has seen; an entry the Tracker refuses
 *   for good is dropped, and an entry that waits holds up only the ones of its own kind. Switching the work record off
 *   empties the queue. A session that goes on after a restart counts its keys from the time of the restart, so none of
 *   them is one the Tracker has seen.
 * - A command and a question leave only in their shape, without the values given in them (`approvalBody`).
 */
import { createHash } from 'node:crypto'
import type { Approval, ApprovalKind } from '@shared/approval'
import { usageRootsFor } from '@shared/history-consent'
import type { AgentId, TerminalInfo, UsageAgent } from '@shared/types'
import {
  approvalBody,
  highestUse,
  isWorkRecordMode,
  type SessionUse,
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

type RecordKind = Parameters<typeof postTrackerRecord>[2]

const KEY_NAME: Record<RecordKind, string> = { usage: 'usage', approvals: 'approval', rules: 'rules' }

export interface WorkRecordState {
  sent: Map<string, SessionUse>
  waiting: Array<{ kind: RecordKind; key: string; body: Record<string, unknown> }>
  count: number
}

export const newWorkRecord = (): WorkRecordState => ({ sent: new Map(), waiting: [], count: 0 })

export async function startFrom(state: WorkRecordState, info: TerminalInfo): Promise<void> {
  const agent = info.agent && COUNTED[info.agent]
  if (!agent || !info.agentSession || workRecordMode(info.projectId ?? '') === 'off') return
  state.sent.set(info.agentSession, await usedBy(agent, info.agentSession))
}

const nextKey = (state: WorkRecordState, session: string, kind: RecordKind): string => {
  state.count += 1
  return `${session}:${KEY_NAME[kind]}:${state.count}`
}

function isOff(state: WorkRecordState, projectId: string): boolean {
  if (workRecordMode(projectId) !== 'off') return false
  state.waiting.length = 0
  return true
}

export async function sendUsage(
  state: WorkRecordState,
  info: TerminalInfo,
  target: TrackerSessionTarget,
  session: string
): Promise<void> {
  if (isOff(state, target.projectId)) return
  const agent = info.agent && COUNTED[info.agent]
  const conversation = info.agentSession
  if (agent && conversation) {
    const now = await usedBy(agent, conversation)
    const before = state.sent.get(conversation) ?? {}
    const settings = getSettings()
    const isPlan = workRecordMode(target.projectId) === 'subscription' || settings.cost.plans[agent].on
    const paid = isPlan ? 'subscription' : 'api'
    const at = new Date()
    for (const { model, use } of usageSince(now, before)) {
      const body = { ...usageBody({ agent, model, use, paid, at }, currentPrices(settings)) }
      state.waiting.push({ kind: 'usage', key: nextKey(state, session, 'usage'), body })
    }
    state.sent.set(conversation, highestUse(now, before))
  }
  await sendWaiting(state, target, session)
}

async function sendNext(
  state: WorkRecordState,
  next: WorkRecordState['waiting'][number],
  target: TrackerSessionTarget,
  session: string
): Promise<unknown> {
  try {
    await postTrackerRecord(target, session, next.kind, next.body, next.key)
  } catch (error) {
    const status = error instanceof TrackerRefusal ? error.status : 0
    if (CAN_PASS.has(status)) next.key = nextKey(state, session, next.kind)
    if (status < 400 || status >= 500 || CAN_PASS.has(status)) return error
  }
  state.waiting.splice(state.waiting.indexOf(next), 1)
  return undefined
}

async function sendKind(
  state: WorkRecordState,
  kind: RecordKind,
  target: TrackerSessionTarget,
  session: string
): Promise<unknown> {
  const next = state.waiting.find((entry) => entry.kind === kind)
  if (!next) return undefined
  return (await sendNext(state, next, target, session)) ?? sendKind(state, kind, target, session)
}

async function sendWaiting(
  state: WorkRecordState,
  target: TrackerSessionTarget,
  session: string,
  kinds: readonly RecordKind[] = ['rules', 'approvals', 'usage']
): Promise<void> {
  const [kind, ...others] = kinds
  if (!kind) return
  const error = await sendKind(state, kind, target, session)
  if (error && !(error instanceof TrackerRefusal)) throw error
  await sendWaiting(state, target, session, others)
  if (error) throw error
}

export async function sendApproval(
  state: WorkRecordState,
  answered: { approval: Approval; kind: ApprovalKind; at: Date },
  target: TrackerSessionTarget,
  session: string
): Promise<void> {
  if (isOff(state, target.projectId)) return
  const body = { ...approvalBody(answered.approval, answered.kind, answered.at) }
  state.waiting.push({ kind: 'approvals', key: nextKey(state, session, 'approvals'), body })
  await sendWaiting(state, target, session)
}

export async function sendRules(
  state: WorkRecordState,
  projectPath: string,
  target: TrackerSessionTarget,
  session: string
): Promise<void> {
  if (isOff(state, target.projectId)) return
  const text = readInside(projectPath, [RULES_FILE], RULES_LIMIT)
  if (!text) return
  const sha256 = createHash('sha256').update(text).digest('hex')
  const body = { name: RULES_FILE, version: sha256.slice(0, 12), sha256, at: new Date().toISOString() }
  const key = state.count ? `${session}:rules:${body.version}` : `${session}:rules`
  state.waiting.push({ kind: 'rules', key, body })
  await sendWaiting(state, target, session)
}
