/*
 * Pure helpers for GitHub issues returned by the GitHub CLI: a list or a
 * single issue with comments, used by the issues panel in the code view.
 */
export type IssueListState = 'open' | 'closed' | 'all'
export type IssueState = 'OPEN' | 'CLOSED'

export interface IssueComment {
  author: string
  body: string
  createdAt?: string
}

export interface RepoIssue {
  number: number
  title: string
  state: IssueState
  url: string
  body?: string
  author?: string
  updatedAt?: string
  labels: string[]
  comments?: IssueComment[]
}

export interface IssueLink {
  number: number
  title: string
  url: string
}

function loginOf(raw: unknown): string | undefined {
  if (typeof raw === 'string' && raw.trim()) return raw.trim()
  if (raw && typeof raw === 'object' && typeof (raw as { login?: unknown }).login === 'string') {
    const login = (raw as { login: string }).login.trim()
    return login || undefined
  }
  return undefined
}

function labelsOf(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const names: string[] = []
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) names.push(item.trim())
    else if (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') {
      const name = (item as { name: string }).name.trim()
      if (name) names.push(name)
    }
  }
  return names
}

function urlOf(raw: unknown, number: number): string | undefined {
  if (typeof raw !== 'string') return undefined
  const url = raw.trim()
  if (!/^https?:\/\//i.test(url)) return undefined
  if (!url.includes(`/issues/${number}`)) return undefined
  return url
}

export function parseIssueComment(raw: unknown): IssueComment | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const row = raw as { author?: unknown; body?: unknown; createdAt?: unknown }
  if (typeof row.body !== 'string' || !row.body.trim()) return undefined
  const author = loginOf(row.author) || 'unknown'
  const createdAt = typeof row.createdAt === 'string' && row.createdAt.trim() ? row.createdAt.trim() : undefined
  return { author, body: row.body, ...(createdAt ? { createdAt } : {}) }
}

export function parseIssue(raw: unknown): RepoIssue | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const row = raw as {
    number?: unknown
    title?: unknown
    state?: unknown
    url?: unknown
    body?: unknown
    author?: unknown
    updatedAt?: unknown
    labels?: unknown
    comments?: unknown
  }
  const number =
    typeof row.number === 'number' && Number.isInteger(row.number) && row.number > 0 ? row.number : undefined
  if (!number || typeof row.title !== 'string' || !row.title.trim()) return undefined
  const state =
    row.state === 'CLOSED' || row.state === 'closed'
      ? 'CLOSED'
      : row.state === 'OPEN' || row.state === 'open'
        ? 'OPEN'
        : undefined
  if (!state) return undefined
  const url = urlOf(row.url, number)
  if (!url) return undefined
  const body = typeof row.body === 'string' && row.body.trim() ? row.body : undefined
  const author = loginOf(row.author)
  const updatedAt = typeof row.updatedAt === 'string' && row.updatedAt.trim() ? row.updatedAt.trim() : undefined
  const comments = Array.isArray(row.comments)
    ? row.comments.map((c) => parseIssueComment(c)).filter((c): c is IssueComment => !!c)
    : undefined
  return {
    number,
    title: row.title.trim(),
    state,
    url,
    labels: labelsOf(row.labels),
    ...(body ? { body } : {}),
    ...(author ? { author } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    ...(comments ? { comments } : {})
  }
}

export function parseIssueList(raw: unknown): RepoIssue[] {
  if (!Array.isArray(raw)) return []
  const issues: RepoIssue[] = []
  const seen = new Set<number>()
  for (const row of raw) {
    const issue = parseIssue(row)
    if (!issue || seen.has(issue.number)) continue
    seen.add(issue.number)
    issues.push(issue)
  }
  return issues
}

export function issueSessionPrompt(issue: IssueLink): string {
  return `Zgłoszenie #${issue.number}: ${issue.title}\n${issue.url}`
}

export function parseIssueLink(raw: unknown): IssueLink | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const row = raw as { number?: unknown; title?: unknown; url?: unknown }
  const number =
    typeof row.number === 'number' && Number.isInteger(row.number) && row.number > 0 ? row.number : undefined
  if (!number || typeof row.title !== 'string' || !row.title.trim()) return undefined
  const url = urlOf(row.url, number)
  if (!url) return undefined
  return { number, title: row.title.trim(), url }
}
