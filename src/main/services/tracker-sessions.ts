/*
 * Posts agent session lifecycle updates (start, state changes, plan updates, STATE.md hand-offs,
 * and finish) to a Skribly Tracker instance using the W3-A-T01 agent-sessions REST contract
 * (W3-A-T18). Reporting is opt-in per project and disabled by default; when enabled, all network
 * traffic passes through netFetch under the `tracker-sessions` privacy sheet entry so offline mode
 * and the local privacy ledger govern every call.
 */
import { netFetch } from './network'

export type TrackerAgentKind = 'claude-code' | 'codex' | 'gemini' | 'cursor' | 'other'
export type TrackerPlanStepState = 'pending' | 'doing' | 'done'
export type TrackerActivityKind = 'message' | 'tool' | 'plan' | 'waiting' | 'handoff'
export type TrackerSessionOutcome = 'completed' | 'failed' | 'cancelled'

export interface TrackerPlanStep {
  title: string
  state: TrackerPlanStepState
}

export interface TrackerSessionTarget {
  baseUrl: string
  token: string
}

export interface TrackerSessionRecord {
  id: string
  issue_key: string
  state: 'started' | 'working' | 'waiting' | 'finished' | 'failed'
  plan: TrackerPlanStep[]
}

export type SessionFetcher = (url: string, init: RequestInit) => Promise<Response>

const MAX_HANDOFF_BYTES = 64 * 1024
const enabledProjects = new Set<string>()

export function isProjectSessionSyncEnabled(projectId: string): boolean {
  return enabledProjects.has(projectId)
}

export function setProjectSessionSyncEnabled(projectId: string, enabled: boolean): void {
  if (enabled) enabledProjects.add(projectId)
  else enabledProjects.delete(projectId)
}

export function resetProjectSessionSync(): void {
  enabledProjects.clear()
}

export function truncateUtf8(text: string, maxBytes: number = MAX_HANDOFF_BYTES): string {
  const encoded = Buffer.from(text, 'utf8')
  if (encoded.length <= maxBytes) return text
  return encoded.subarray(0, maxBytes).toString('utf8')
}

function defaultFetcher(url: string, init: RequestInit): Promise<Response> {
  return netFetch('tracker-sessions', url, init)
}

function apiUrl(baseUrl: string, pathname: string): string {
  return `${baseUrl.replace(/\/+$/u, '')}/api/v1${pathname}`
}

async function sendJson<T>(
  target: TrackerSessionTarget,
  method: 'POST' | 'PUT',
  pathname: string,
  body: unknown,
  fetcher: SessionFetcher = defaultFetcher
): Promise<T> {
  const response = await fetcher(apiUrl(target.baseUrl, pathname), {
    method,
    headers: {
      Authorization: `Bearer ${target.token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(body)
  })
  if (!response.ok) {
    throw new Error(`Tracker session request failed with HTTP ${response.status}`)
  }
  const text = response.status === 204 ? '' : await response.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export async function startTrackerSession(
  opts: {
    projectId: string
    issueKey: string
    agentKind: TrackerAgentKind
    plan?: TrackerPlanStep[]
    target: TrackerSessionTarget
  },
  fetcher?: SessionFetcher
): Promise<TrackerSessionRecord | null> {
  if (!isProjectSessionSyncEnabled(opts.projectId)) return null
  const key = encodeURIComponent(opts.issueKey)
  const payload = {
    kind: opts.agentKind,
    ...(opts.plan ? { plan: opts.plan } : {})
  }
  const result = await sendJson<{ data?: TrackerSessionRecord } | TrackerSessionRecord>(
    opts.target,
    'POST',
    `/issues/${key}/agent-sessions`,
    payload,
    fetcher
  )
  return 'data' in result && result.data ? result.data : (result as TrackerSessionRecord)
}

export async function postSessionActivity(
  opts: {
    projectId: string
    sessionId: string
    kind: TrackerActivityKind
    text: string
    target: TrackerSessionTarget
  },
  fetcher?: SessionFetcher
): Promise<boolean> {
  if (!isProjectSessionSyncEnabled(opts.projectId)) return false
  const id = encodeURIComponent(opts.sessionId)
  await sendJson(
    opts.target,
    'POST',
    `/agent-sessions/${id}/activity`,
    { kind: opts.kind, text: truncateUtf8(opts.text) },
    fetcher
  )
  return true
}

export async function updateSessionPlan(
  opts: {
    projectId: string
    sessionId: string
    plan: TrackerPlanStep[]
    target: TrackerSessionTarget
  },
  fetcher?: SessionFetcher
): Promise<boolean> {
  if (!isProjectSessionSyncEnabled(opts.projectId)) return false
  const id = encodeURIComponent(opts.sessionId)
  await sendJson(opts.target, 'PUT', `/agent-sessions/${id}/plan`, { plan: opts.plan }, fetcher)
  return true
}

export async function postSessionHandoff(
  opts: {
    projectId: string
    sessionId: string
    stateMdText: string
    target: TrackerSessionTarget
  },
  fetcher?: SessionFetcher
): Promise<boolean> {
  return postSessionActivity(
    {
      projectId: opts.projectId,
      sessionId: opts.sessionId,
      kind: 'handoff',
      text: opts.stateMdText,
      target: opts.target
    },
    fetcher
  )
}

export async function finishTrackerSession(
  opts: {
    projectId: string
    sessionId: string
    outcome: TrackerSessionOutcome
    target: TrackerSessionTarget
  },
  fetcher?: SessionFetcher
): Promise<boolean> {
  if (!isProjectSessionSyncEnabled(opts.projectId)) return false
  const id = encodeURIComponent(opts.sessionId)
  await sendJson(opts.target, 'POST', `/agent-sessions/${id}/finish`, { outcome: opts.outcome }, fetcher)
  return true
}
