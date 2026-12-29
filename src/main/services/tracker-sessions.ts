/*
 * Reports Skribly Agent session lifecycle, plans, and STATE.md handoffs to Skribly Tracker (W3-A-T18).
 * Payloads and snake_case resources match `@skribly/core`'s `src/contracts/agent-sessions.ts` (W3-A-T01)
 * 1-to-1: `POST /api/v1/issues/:issue/agent-sessions`, `POST /api/v1/agent-sessions/:session/activity`,
 * `PUT /api/v1/agent-sessions/:session/plan`, and `POST /api/v1/agent-sessions/:session/finish`.
 * `postTrackerRecord` adds an entry of the work record with its Idempotency-Key. An answer that is not a
 * success is thrown as `TrackerRefusal` with its status, so a caller can tell a refusal from a lost connection:
 * `refusedForNow` is one that can pass (no access, a monthly limit, too many requests), after which a call needs a new
 * Idempotency-Key, since the Tracker repeats the answer of a key it has seen; `refusedForGood` is one that cannot.
 * `readTrackerSessions` reads what changed in the sessions of an issue since a sync point (`GET
 * /api/v1/sync/issues/:issue/agent-sessions`), whole when there is none, and `linkTrackerWork` writes one link of the
 * work graph (`POST /api/v1/issues/:issue/links`). An answer of the Tracker is read as untrusted data.
 * Per-project opt-in (off by default) is persisted in the app store (`tracker-session-projects`). Taking messages from the
 * issue page is a second, separate opt-in (`tracker-message-projects`): it needs the first one, and switching the first one
 * off takes it back, so nobody who only agreed to send starts to receive. Activity
 * texts exceeding 64 KiB of UTF-8 are refused with a clear notice rather than truncated mid-codepoint.
 */
import fs from 'node:fs'
import path from 'node:path'
import { withoutFinalSlashes } from '../../shared/slash-edges'
import { netFetch } from './network'
import { writeFresh } from './task-files'

export const AGENT_KINDS = ['claude-code', 'codex', 'gemini', 'cursor', 'other'] as const
export type TrackerAgentKind = (typeof AGENT_KINDS)[number]

export const AGENT_PLAN_STEP_STATES = ['pending', 'doing', 'done'] as const
export type TrackerPlanStepState = (typeof AGENT_PLAN_STEP_STATES)[number]

export const AGENT_ACTIVITY_KINDS = ['message', 'tool', 'plan', 'waiting', 'handoff'] as const
export type TrackerActivityKind = (typeof AGENT_ACTIVITY_KINDS)[number]

export const AGENT_SESSION_OUTCOMES = ['completed', 'failed', 'cancelled'] as const
export type TrackerSessionOutcome = (typeof AGENT_SESSION_OUTCOMES)[number]

export const AGENT_ACTIVITY_TEXT_MAX_BYTES = 64 * 1024

export interface TrackerPlanStep {
  title: string
  state: TrackerPlanStepState
}

export type TrackerActivityAuthor = { type: 'agent' } | { type: 'person'; user_id: number; name: string | null }

export interface TrackerSessionActivity {
  id: string
  kind: TrackerActivityKind
  text: string
  at: string
  author?: TrackerActivityAuthor
}

export interface TrackerSessionDelta {
  items: TrackerAgentSession[]
  syncId?: string
}

export type TrackerWorkLink =
  | { kind: 'branch'; repository_url: string; branch_name: string }
  | { kind: 'commit'; repository_url: string; commit_sha: string }
  | { kind: 'pull_request'; pull_request_url: string }

export interface TrackerAgentSession {
  id: string
  issue_key: string
  project_id: number
  actor: {
    type: 'agent'
    kind: TrackerAgentKind
    installation_id: string | null
    user_id: number | null
  }
  state: 'started' | 'working' | 'waiting' | 'finished' | 'failed'
  plan: TrackerPlanStep[]
  activity: TrackerSessionActivity[]
  started_at: string
  updated_at: string
  finished_at: string | null
  outcome: TrackerSessionOutcome | null
}

export interface TrackerSessionTarget {
  baseUrl: string
  token: string
  projectId: string
  transport?: (input: string | URL, init?: RequestInit) => Promise<Response>
}

export interface ProjectToggleStore {
  read(): string[]
  write(ids: string[]): void
}

function memoryToggleStore(): ProjectToggleStore {
  let ids: string[] = []
  return {
    read: () => ids,
    write: (next) => {
      ids = next
    }
  }
}

let toggleStore = memoryToggleStore()
let messageStore = memoryToggleStore()

export function registerTrackerSessionStore(store: ProjectToggleStore, messages: ProjectToggleStore): void {
  toggleStore = store
  messageStore = messages
}

export function createFileToggleStore(filePath: string): ProjectToggleStore {
  return {
    read: () => {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown
        return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
      } catch {
        return []
      }
    },
    write: (ids) => {
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      writeFresh(filePath, `${JSON.stringify([...new Set(ids)], null, 2)}\n`)
      try {
        fs.chmodSync(filePath, 0o600)
      } catch {}
    }
  }
}

export function isTrackerSessionReportingEnabled(projectId: string): boolean {
  return toggleStore.read().includes(projectId)
}

function switchProject(store: ProjectToggleStore, projectId: string, enabled: boolean): void {
  const next = new Set(store.read())
  if (enabled) next.add(projectId)
  else next.delete(projectId)
  store.write([...next])
}

export function setTrackerSessionReporting(projectId: string, enabled: boolean): void {
  if (!enabled) switchProject(messageStore, projectId, false)
  switchProject(toggleStore, projectId, enabled)
}

export function isTrackerMessagesEnabled(projectId: string): boolean {
  return isTrackerSessionReportingEnabled(projectId) && messageStore.read().includes(projectId)
}

export function setTrackerMessages(projectId: string, enabled: boolean): void {
  switchProject(messageStore, projectId, enabled && isTrackerSessionReportingEnabled(projectId))
}

export function assertActivityTextWithinLimit(text: string): string {
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes === 0) throw new Error('Treść wpisu aktywności nie może być pusta.')
  if (bytes > AGENT_ACTIVITY_TEXT_MAX_BYTES) {
    throw new Error(
      `Wpis aktywności ma ${bytes} bajtów UTF-8, co przekracza limit ${AGENT_ACTIVITY_TEXT_MAX_BYTES} bajtów (64 KiB) kontraktu Skribly Core.`
    )
  }
  return text
}

function normalizeBase(baseUrl: string): string {
  return withoutFinalSlashes(baseUrl)
}

export class TrackerRefusal extends Error {
  constructor(
    method: string,
    route: string,
    readonly status: number,
    readonly retryAfterMs = 0
  ) {
    super(`Tracker session request failed (${method} ${route}): HTTP ${status}`)
  }
}

const CAN_PASS: ReadonlySet<number> = new Set([401, 403, 408, 409, 425, 429])

export const refusedForNow = (error: unknown): boolean => error instanceof TrackerRefusal && CAN_PASS.has(error.status)

export const refusedForGood = (error: unknown): boolean =>
  error instanceof TrackerRefusal && error.status >= 400 && error.status < 500 && !CAN_PASS.has(error.status)

function retryAfterOf(response: Response): number {
  const seconds = Number(response.headers.get('retry-after') ?? '')
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0
}

async function sendTracker(
  target: TrackerSessionTarget,
  method: 'GET' | 'POST' | 'PUT',
  route: string,
  body?: Record<string, unknown>,
  key?: string
): Promise<unknown> {
  const url = `${normalizeBase(target.baseUrl)}/api/v1${route}`
  const response = await netFetch(
    'tracker-sessions',
    url,
    {
      method,
      headers: {
        authorization: `Bearer ${target.token}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
        accept: 'application/json',
        ...(key ? { 'idempotency-key': `"${key}"` } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    },
    target.transport
  )
  if (!response.ok) {
    throw new TrackerRefusal(method, route, response.status, retryAfterOf(response))
  }
  return response.json()
}

async function callTrackerJson<T>(
  target: TrackerSessionTarget,
  method: 'POST' | 'PUT',
  route: string,
  body: Record<string, unknown>,
  key?: string
): Promise<T> {
  const envelope = (await sendTracker(target, method, route, body, key)) as { data?: T }
  if (!envelope || typeof envelope !== 'object' || !envelope.data) {
    throw new Error(`Tracker session response missing data envelope (${method} ${route})`)
  }
  return envelope.data
}

export async function startTrackerAgentSession(
  target: TrackerSessionTarget,
  issueKey: string,
  agent: TrackerAgentKind,
  plan?: TrackerPlanStep[],
  key?: string
): Promise<TrackerAgentSession | null> {
  if (!isTrackerSessionReportingEnabled(target.projectId)) return null
  return callTrackerJson<TrackerAgentSession>(
    target,
    'POST',
    `/issues/${encodeURIComponent(issueKey)}/agent-sessions`,
    {
      agent,
      ...(plan ? { plan } : {})
    },
    key
  )
}

export async function postTrackerSessionActivity(
  target: TrackerSessionTarget,
  sessionId: string,
  kind: TrackerActivityKind,
  text: string
): Promise<TrackerAgentSession | null> {
  if (!isTrackerSessionReportingEnabled(target.projectId)) return null
  const checked = assertActivityTextWithinLimit(text)
  return callTrackerJson<TrackerAgentSession>(
    target,
    'POST',
    `/agent-sessions/${encodeURIComponent(sessionId)}/activity`,
    { kind, text: checked }
  )
}

export async function updateTrackerSessionPlan(
  target: TrackerSessionTarget,
  sessionId: string,
  plan: TrackerPlanStep[]
): Promise<TrackerAgentSession | null> {
  if (!isTrackerSessionReportingEnabled(target.projectId)) return null
  return callTrackerJson<TrackerAgentSession>(target, 'PUT', `/agent-sessions/${encodeURIComponent(sessionId)}/plan`, {
    plan
  })
}

export async function finishTrackerSession(
  target: TrackerSessionTarget,
  sessionId: string,
  outcome: TrackerSessionOutcome
): Promise<TrackerAgentSession | null> {
  if (!isTrackerSessionReportingEnabled(target.projectId)) return null
  return callTrackerJson<TrackerAgentSession>(
    target,
    'POST',
    `/agent-sessions/${encodeURIComponent(sessionId)}/finish`,
    { outcome }
  )
}

export async function postTrackerRecord(
  target: TrackerSessionTarget,
  sessionId: string,
  kind: 'usage' | 'approvals' | 'rules',
  body: Record<string, unknown>,
  key: string
): Promise<void> {
  if (!isTrackerSessionReportingEnabled(target.projectId)) return
  await callTrackerJson(target, 'POST', `/agent-sessions/${encodeURIComponent(sessionId)}/${kind}`, body, key)
}

const DELTA_PAGES = 20

const isSession = (value: unknown): value is TrackerAgentSession => {
  const session = value as TrackerAgentSession | null
  return typeof session === 'object' && typeof session?.id === 'string' && Array.isArray(session.activity)
}

export async function readTrackerSessions(
  target: TrackerSessionTarget,
  issueKey: string,
  since?: string,
  pages = DELTA_PAGES
): Promise<TrackerSessionDelta> {
  if (!isTrackerSessionReportingEnabled(target.projectId)) return { items: [], syncId: since }
  const query = since ? `?since=${encodeURIComponent(since)}` : ''
  const route = `/sync/issues/${encodeURIComponent(issueKey)}/agent-sessions${query}`
  const page = (await sendTracker(target, 'GET', route)) as { items?: unknown; syncId?: unknown; more?: unknown } | null
  if (!Array.isArray(page?.items) || typeof page.syncId !== 'string') {
    throw new Error('Tracker sync response has another shape (GET /sync/issues/…/agent-sessions)')
  }
  const items = page.items.filter(isSession)
  if (page.more !== true || page.syncId === since || pages <= 1) return { items, syncId: page.syncId }
  const rest = await readTrackerSessions(target, issueKey, page.syncId, pages - 1)
  return { items: [...items, ...rest.items], syncId: rest.syncId }
}

export async function linkTrackerWork(
  target: TrackerSessionTarget,
  issueKey: string,
  link: TrackerWorkLink
): Promise<void> {
  if (!isTrackerSessionReportingEnabled(target.projectId)) return
  await callTrackerJson(target, 'POST', `/issues/${encodeURIComponent(issueKey)}/links`, { ...link })
}
