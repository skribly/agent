/*
 * Posts agent session states and STATE.md hand-offs to Skribly Tracker agent sessions (W3-A-T18), using the client
 * of tracker-sessions.ts. It listens to the status and exit events of the terminal panes: an agent pane started for
 * a task (taskKey) in a project whose reporting is switched on, and whose tracker is a Skribly Tracker account,
 * opens a Tracker agent session on its first status. Later status changes go out as activity right away, well
 * within ten seconds: working, done and idle as a message, blocked as waiting. When the pane exits, the task's
 * STATE.md is posted as a handoff (cut to the contract's 64 KiB on a character boundary) and the Tracker session
 * is finished as completed, or failed when the pane exited with a non-zero code. Panes on an SSH machine are left
 * out, because their STATE.md is not on this computer. Every call of one pane runs after the previous one, and a
 * failed call is dropped quietly so reporting never disturbs the pane. Only the start of a session is tried again, with a
 * later status (at most every 30 s) and at the end of the pane, when it did not arrive or the Tracker refused it for now
 * (a monthly limit, no access): the approvals answered meanwhile wait for it, and what the conversation used is counted
 * from the start of the pane. All of it belongs to the address and the token of that time. When the account gets another
 * token or address, what was not sent is dropped, and the pane starts again from there. A project that also chose the
 * work record (tracker-work-records.ts) sends its rules when the session opens, what the conversation used after every
 * finished turn and before the end, and each approval answered with the app's buttons. While the session is open,
 * tracker-replies.ts shows the messages people write on the issue page under the pane when the project also switched
 * that on; a pane restored after a restart goes on with its session when that is still open. After a finished turn and
 * at the end the pushed work of the task is linked to the issue (tracker-work-links.ts). A session is only ever told to
 * the tracker account it was opened with, and only for a task that came from that account (tracker-target.ts).
 * Reporting is off per project until a person switches it on in the project's settings.
 */
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import type { Approval, ApprovalKind } from '@shared/approval'
import type { TerminalInfo, TerminalStatus } from '@shared/types'
import { dataDir } from '../store'
import { getProject } from './projects'
import { terminalEvents } from './pty'
import { readTaskState } from './task-state-file'
import { taskDir } from './tasks'
import { endReplies, followReplies, forgetReplies, openSessionOf } from './tracker-replies'
import {
  AGENT_ACTIVITY_TEXT_MAX_BYTES,
  createFileToggleStore,
  finishTrackerSession,
  isTrackerSessionReportingEnabled,
  postTrackerSessionActivity,
  refusedForGood,
  refusedForNow,
  registerTrackerSessionStore,
  startTrackerAgentSession,
  type TrackerActivityKind,
  type TrackerAgentKind
} from './tracker-sessions'
import { trackerTarget, type TaskTrackerTarget } from './tracker-target'
import { linkTaskWork } from './tracker-work-links'
import {
  newWorkRecord,
  sendApproval,
  sendRules,
  sendUsage,
  startFrom,
  type WorkRecordState
} from './tracker-work-records'

type SessionJob = (target: TaskTrackerTarget, id: string) => Promise<void>

interface Reported {
  session?: string
  key: string
  triedAt: number
  closed: boolean
  held: SessionJob[]
  last?: TerminalStatus
  chain: Promise<void>
  ended: boolean
  record: WorkRecordState
  account?: string
  sender?: string
}

const RETRY_MS = 30_000
const HELD_MAX = 200

const reported = new Map<string, Reported>()

const AGENT_KIND: Record<string, TrackerAgentKind> = {
  claude: 'claude-code',
  codex: 'codex',
  gemini: 'gemini',
  cursor: 'cursor'
}

export function activityFor(status: TerminalStatus): { kind: TrackerActivityKind; text: string } | undefined {
  if (status === 'working') return { kind: 'message', text: 'working' }
  if (status === 'blocked') return { kind: 'waiting', text: 'waiting for you' }
  if (status === 'done') return { kind: 'message', text: 'finished a turn' }
  if (status === 'idle') return { kind: 'message', text: 'idle' }
  return undefined
}

export function cutToLimit(text: string, limit = AGENT_ACTIVITY_TEXT_MAX_BYTES): string {
  if (Buffer.byteLength(text, 'utf8') <= limit) return text
  let out = ''
  let bytes = 0
  for (const char of text) {
    const size = Buffer.byteLength(char, 'utf8')
    if (bytes + size > limit) break
    out += char
    bytes += size
  }
  return out
}

const eligible = (info: TerminalInfo): boolean =>
  Boolean(info.agent && info.projectId && info.taskKey && !info.machine && !info.hidden)

function queue(entry: Reported, job: () => Promise<void>): void {
  entry.chain = entry.chain.then(job).catch(() => undefined)
}

const targetOf = async (info: TerminalInfo): Promise<TaskTrackerTarget | undefined> =>
  info.projectId && info.taskKey ? trackerTarget(info.projectId, info.taskKey) : undefined

function withSession(entry: Reported, info: TerminalInfo, job: SessionJob): void {
  queue(entry, async () => {
    const id = entry.session
    const target = id ? await targetOf(info) : undefined
    if (id && target && target.sender === entry.sender) await job(target, id)
  })
}

const fresh = () => ({ record: newWorkRecord(), key: randomUUID(), triedAt: 0, closed: false, held: [] })

async function begin(entry: Reported, info: TerminalInfo, target?: TaskTrackerTarget): Promise<void> {
  Object.assign(entry, fresh(), {
    session: undefined,
    account: target?.account,
    sender: target?.sender
  })
  await startFrom(entry.record, info)
}

async function openSession(
  info: TerminalInfo,
  entry: Reported,
  target: TaskTrackerTarget
): Promise<string | undefined> {
  if (!info.taskKey) return undefined
  const open = await openSessionOf(info)
  if (open) {
    entry.record.count = Date.now()
    return open
  }
  const agent = AGENT_KIND[info.agent ?? ''] ?? 'other'
  return (await startTrackerAgentSession(target, info.taskKey, agent, undefined, entry.key))?.id
}

async function tryToOpen(entry: Reported, info: TerminalInfo, atEnd = false): Promise<void> {
  const target = await targetOf(info)
  if (target && target.sender !== entry.sender) {
    if (atEnd || (entry.account && entry.account !== target.account)) return
    await begin(entry, info, target)
  }
  if (entry.session || entry.closed || (!atEnd && Date.now() - entry.triedAt < RETRY_MS)) return
  entry.triedAt = Date.now()
  try {
    entry.session = target && (await openSession(info, entry, target))
    entry.closed = !entry.session
  } catch (error) {
    entry.closed = refusedForGood(error)
    if (refusedForNow(error)) entry.key = randomUUID()
  }
  const id = entry.session
  if (!id || !target) return
  if (!entry.ended) followReplies(lastInfo.get(info.id) ?? info, id, target.account)
  await sendRules(entry.record, getProject(target.projectId).path, target, id).catch(() => undefined)
  const send = (done: Promise<void>, job: SessionJob) => done.then(() => job(target, id)).catch(() => undefined)
  await entry.held.splice(0).reduce(send, Promise.resolve())
}

function linkWork(entry: Reported, info: TerminalInfo): void {
  withSession(entry, info, (target) => linkTaskWork(target.projectId, info.taskKey ?? ''))
}

function onStatus(info: TerminalInfo): void {
  if (!eligible(info)) return
  let entry = reported.get(info.id)
  if (!entry) {
    if (info.status === 'exited') return
    if (!info.projectId || !isTrackerSessionReportingEnabled(info.projectId)) return
    entry = { chain: Promise.resolve(), ended: false, ...fresh() }
    reported.set(info.id, entry)
    const opened = entry
    queue(entry, async () => begin(opened, info, await targetOf(info)))
  }
  if (entry.ended || entry.last === info.status) return
  entry.last = info.status
  const current = entry
  const snapshot = { ...info }
  queue(current, () => tryToOpen(current, snapshot))
  const activity = activityFor(info.status)
  if (!activity) return
  withSession(current, snapshot, async (target, id) => {
    await postTrackerSessionActivity(target, id, activity.kind, activity.text)
  })
  if (info.status === 'done') {
    withSession(current, snapshot, (target, id) => sendUsage(current.record, snapshot, target, id))
  }
  if (info.status === 'done' || info.status === 'idle') linkWork(current, snapshot)
}

function onApproval(answered: { id: string; approval: Approval; kind: ApprovalKind }): void {
  const entry = reported.get(answered.id)
  const info = lastInfo.get(answered.id)
  if (!entry || entry.ended || !info) return
  const at = new Date()
  const job: SessionJob = (target, id) => sendApproval(entry.record, { ...answered, at }, target, id)
  queue(entry, async () => {
    if (!entry.session && !entry.closed && entry.held.length < HELD_MAX) entry.held.push(job)
  })
  withSession(entry, info, job)
}

function onExit(payload: { id: string; exitCode: number }): void {
  const entry = reported.get(payload.id)
  if (!entry || entry.ended) return
  entry.ended = true
  const info = lastInfo.get(payload.id)
  const left = endReplies(payload.id)
  if (info) {
    queue(entry, () => tryToOpen(entry, info, true))
    linkWork(entry, info)
  }
  queue(entry, async () => {
    reported.delete(payload.id)
    lastInfo.delete(payload.id)
    if (!info?.projectId || !info.taskKey) return
    const id = entry.session
    const target = id ? await targetOf(info) : undefined
    if (!id || !target || target.sender !== entry.sender) return
    let state = ''
    try {
      state = readTaskState(getProject(info.projectId).path, taskDir(getProject(info.projectId).path, info.taskKey))
    } catch {
      state = ''
    }
    await sendUsage(entry.record, info, target, id).catch(() => undefined)
    if (state.trim()) await postTrackerSessionActivity(target, id, 'handoff', cutToLimit(state.trim()))
    await finishTrackerSession(target, id, payload.exitCode === 0 ? 'completed' : 'failed')
    if (!left) forgetReplies(payload.id)
  })
}

const lastInfo = new Map<string, TerminalInfo>()

function onPaneStatus(info: TerminalInfo): void {
  if (eligible(info)) lastInfo.set(info.id, { ...info })
  onStatus(info)
}

export function startTrackerSessionReporter(): () => void {
  registerTrackerSessionStore(
    createFileToggleStore(path.join(dataDir(), 'tracker-session-projects.json')),
    createFileToggleStore(path.join(dataDir(), 'tracker-message-projects.json'))
  )
  terminalEvents.on('status', onPaneStatus)
  terminalEvents.on('exit', onExit)
  terminalEvents.on('approval', onApproval)
  return () => {
    terminalEvents.off('status', onPaneStatus)
    terminalEvents.off('exit', onExit)
    terminalEvents.off('approval', onApproval)
  }
}
