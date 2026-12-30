/*
 * Builds a unified chronological timeline for an agent session from prompts,
 * file changes, approvals, and git commits so users can trace what happened when.
 */

export type TimelineEventKind = 'prompt' | 'file' | 'approval' | 'commit'

export interface TimelinePromptInput {
  id: string
  at: number
  text: string
  model?: string
}

export interface TimelineFileInput {
  id: string
  at: number
  path: string
  action: 'added' | 'modified' | 'deleted' | 'renamed'
  additions?: number
  deletions?: number
}

export interface TimelineApprovalInput {
  id: string
  at: number
  tool: string
  decision: 'approved' | 'denied' | 'pending'
  detail?: string
}

export interface TimelineCommitInput {
  id: string
  at: number
  hash: string
  subject: string
  filesChanged?: number
}

export interface SessionTimelineInput {
  prompts?: readonly TimelinePromptInput[]
  files?: readonly TimelineFileInput[]
  approvals?: readonly TimelineApprovalInput[]
  commits?: readonly TimelineCommitInput[]
}

export interface SessionTimelineEvent {
  id: string
  kind: TimelineEventKind
  at: number
  elapsedMs: number
  title: string
  subtitle?: string
  meta?: Record<string, string | number | boolean>
}

export interface SessionTimelineFilter {
  kinds?: readonly TimelineEventKind[]
  since?: number
  until?: number
  query?: string
}

const KIND_ORDER: Record<TimelineEventKind, number> = {
  prompt: 0,
  approval: 1,
  file: 2,
  commit: 3
}

function truncateText(text: string, max = 120): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, Math.max(1, max - 1)).trimEnd()}…`
}

export function buildSessionTimeline(
  input: SessionTimelineInput,
  filter?: SessionTimelineFilter
): SessionTimelineEvent[] {
  const raw: Omit<SessionTimelineEvent, 'elapsedMs'>[] = []

  for (const prompt of input.prompts ?? []) {
    raw.push({
      id: `prompt:${prompt.id}`,
      kind: 'prompt',
      at: prompt.at,
      title: truncateText(prompt.text),
      subtitle: prompt.model,
      meta: prompt.model ? { model: prompt.model } : undefined
    })
  }

  for (const file of input.files ?? []) {
    const meta: Record<string, string | number | boolean> = {
      path: file.path,
      action: file.action
    }
    if (file.additions !== undefined) meta.additions = file.additions
    if (file.deletions !== undefined) meta.deletions = file.deletions
    const statParts: string[] = [file.action]
    if (file.additions !== undefined || file.deletions !== undefined) {
      statParts.push(`+${file.additions ?? 0} -${file.deletions ?? 0}`)
    }
    raw.push({
      id: `file:${file.id}`,
      kind: 'file',
      at: file.at,
      title: file.path,
      subtitle: statParts.join(' · '),
      meta
    })
  }

  for (const approval of input.approvals ?? []) {
    raw.push({
      id: `approval:${approval.id}`,
      kind: 'approval',
      at: approval.at,
      title: `${approval.tool} (${approval.decision})`,
      subtitle: approval.detail ? truncateText(approval.detail, 100) : undefined,
      meta: {
        tool: approval.tool,
        decision: approval.decision
      }
    })
  }

  for (const commit of input.commits ?? []) {
    const shortHash = commit.hash.slice(0, 7)
    raw.push({
      id: `commit:${commit.id}`,
      kind: 'commit',
      at: commit.at,
      title: `${shortHash} ${truncateText(commit.subject, 100)}`,
      subtitle: commit.filesChanged !== undefined ? `${commit.filesChanged} files` : undefined,
      meta: {
        hash: commit.hash,
        ...(commit.filesChanged !== undefined ? { filesChanged: commit.filesChanged } : {})
      }
    })
  }

  const sorted = raw.toSorted((a, b) => {
    if (a.at !== b.at) return a.at - b.at
    if (KIND_ORDER[a.kind] !== KIND_ORDER[b.kind]) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind]
    return a.id.localeCompare(b.id)
  })

  const startAt = sorted.length > 0 ? sorted[0].at : 0
  const allowedKinds = filter?.kinds ? new Set(filter.kinds) : undefined
  const query = filter?.query?.trim().toLowerCase() ?? ''

  const result: SessionTimelineEvent[] = []
  for (const event of sorted) {
    if (allowedKinds && !allowedKinds.has(event.kind)) continue
    if (filter?.since !== undefined && event.at < filter.since) continue
    if (filter?.until !== undefined && event.at > filter.until) continue
    if (query) {
      const hay = `${event.title} ${event.subtitle ?? ''}`.toLowerCase()
      if (!hay.includes(query)) continue
    }
    result.push({
      ...event,
      elapsedMs: Math.max(0, event.at - startAt)
    })
  }
  return result
}

export function summariseTimelineCounts(events: readonly SessionTimelineEvent[]): Record<TimelineEventKind, number> {
  const counts: Record<TimelineEventKind, number> = {
    prompt: 0,
    file: 0,
    approval: 0,
    commit: 0
  }
  for (const event of events) {
    counts[event.kind] += 1
  }
  return counts
}
