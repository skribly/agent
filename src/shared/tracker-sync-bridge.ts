/*
 * Bridges Skribly Agent sessions with Skribly Tracker tabs (Agents, Approvals,
 * Inbox, Work Graph) via structured sync payloads, approval escalations, and
 * `skribly-agent://` deep links.
 */

export interface TrackerSyncSessionInput {
  sessionId: string
  issueKey: string
  agent: string
  model: string
  status: 'running' | 'waiting' | 'finished' | 'failed'
  branch?: string
  commitSha?: string
  pullRequestUrl?: string
  inputTokens: number
  outputTokens: number
  costUsd: number
  modifiedFiles: readonly string[]
  updatedAt: string
}

export interface TrackerWorkGraphLink {
  kind: 'branch' | 'commit' | 'pull_request'
  ref: string
}

export interface TrackerSyncPayload {
  sessionId: string
  issueKey: string
  agent: string
  model: string
  status: TrackerSyncSessionInput['status']
  tokens: { input: number; output: number; total: number }
  costUsd: number
  filesChangedCount: number
  graphLinks: TrackerWorkGraphLink[]
  updatedAt: string
}

export interface TrackerApprovalEscalation {
  issueKey: string
  sessionId: string
  tool: string
  summary: string
  tab: '/approvals'
  inboxFlag: 'agent_waiting'
}

export interface TrackerDeepLinkTarget {
  issueKey: string
  project?: string
  branch?: string
  action: 'open' | 'resume' | 'review'
}

export function buildTrackerSessionSyncPayload(input: TrackerSyncSessionInput): TrackerSyncPayload {
  const graphLinks: TrackerWorkGraphLink[] = []
  if (input.branch?.trim()) graphLinks.push({ kind: 'branch', ref: input.branch.trim() })
  if (input.commitSha?.trim()) graphLinks.push({ kind: 'commit', ref: input.commitSha.trim() })
  if (input.pullRequestUrl?.trim()) {
    graphLinks.push({ kind: 'pull_request', ref: input.pullRequestUrl.trim() })
  }

  const inputTokens = Math.max(0, Math.round(input.inputTokens))
  const outputTokens = Math.max(0, Math.round(input.outputTokens))
  const uniqueFiles = new Set(input.modifiedFiles.map((f) => f.trim()).filter(Boolean))

  return {
    sessionId: input.sessionId.trim(),
    issueKey: input.issueKey.trim(),
    agent: input.agent.trim(),
    model: input.model.trim(),
    status: input.status,
    tokens: {
      input: inputTokens,
      output: outputTokens,
      total: inputTokens + outputTokens
    },
    costUsd: Number(Math.max(0, input.costUsd).toFixed(6)),
    filesChangedCount: uniqueFiles.size,
    graphLinks,
    updatedAt: input.updatedAt
  }
}

export function buildTrackerApprovalEscalation(input: {
  issueKey: string
  sessionId: string
  tool: string
  summary: string
}): TrackerApprovalEscalation {
  return {
    issueKey: input.issueKey.trim(),
    sessionId: input.sessionId.trim(),
    tool: input.tool.trim(),
    summary: input.summary.replace(/\s+/g, ' ').trim().slice(0, 240),
    tab: '/approvals',
    inboxFlag: 'agent_waiting'
  }
}

export function buildTrackerDeepLink(target: TrackerDeepLinkTarget): string {
  const params = new URLSearchParams()
  params.set('issue', target.issueKey.trim())
  if (target.project?.trim()) params.set('project', target.project.trim())
  if (target.branch?.trim()) params.set('branch', target.branch.trim())
  params.set('action', target.action)
  return `skribly-agent://open?${params.toString()}`
}

export function parseTrackerDeepLink(rawUrl: string): TrackerDeepLinkTarget | undefined {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'skribly-agent:' || parsed.hostname !== 'open') return undefined
    const issueKey = parsed.searchParams.get('issue')?.trim()
    if (!issueKey) return undefined
    const project = parsed.searchParams.get('project')?.trim() || undefined
    const branch = parsed.searchParams.get('branch')?.trim() || undefined
    const rawAction = parsed.searchParams.get('action')
    const action: TrackerDeepLinkTarget['action'] =
      rawAction === 'resume' || rawAction === 'review' ? rawAction : 'open'
    return {
      issueKey,
      ...(project ? { project } : {}),
      ...(branch ? { branch } : {}),
      action
    }
  } catch {
    return undefined
  }
}
