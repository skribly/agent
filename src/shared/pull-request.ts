/*
 * Pure helpers for GitHub pull requests as GitHub CLI returns them: a list item, a detail, a short summary of
 * status checks, and the saved-view filters of the pull requests panel. Nothing here talks to the network or to the
 * file system; github.ts and the views store call these after `gh` has run or a file has been read.
 */
export type PullRequestState = 'open' | 'closed' | 'merged'
export type ReviewDecision = 'CHANGES_REQUESTED' | 'APPROVED' | 'REVIEW_REQUIRED'

export interface CheckCounts {
  passing: number
  failing: number
  pending: number
  total: number
}

export interface PullRequestSummary {
  number: number
  title: string
  state: PullRequestState
  isDraft: boolean
  author?: string
  headRefName: string
  baseRefName: string
  url: string
  updatedAt: string
  reviewDecision?: ReviewDecision
  checks: CheckCounts
  autoMerge: boolean
}

export interface PullRequestFile {
  path: string
  additions: number
  deletions: number
}

export interface PullRequestDetail extends PullRequestSummary {
  body: string
  additions: number
  deletions: number
  files: PullRequestFile[]
  mergeable?: string
}

const STATES: ReadonlySet<string> = new Set(['open', 'closed', 'merged', 'OPEN', 'CLOSED', 'MERGED'])
const DECISIONS: ReadonlySet<string> = new Set(['CHANGES_REQUESTED', 'APPROVED', 'REVIEW_REQUIRED'])

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const authorOf = (value: unknown): string | undefined => {
  if (typeof value === 'string' && value) return value
  const rec = asRecord(value)
  const login = rec && text(rec.login)
  return login || undefined
}

const stateOf = (value: unknown): PullRequestState | undefined => {
  const raw = text(value).toLowerCase()
  return raw === 'open' || raw === 'closed' || raw === 'merged' ? raw : undefined
}

export function summarizeChecks(rollup: unknown): CheckCounts {
  const counts: CheckCounts = { passing: 0, failing: 0, pending: 0, total: 0 }
  if (!Array.isArray(rollup)) return counts
  for (const item of rollup) {
    const rec = asRecord(item)
    if (!rec) continue
    const state = text(rec.state || rec.status || rec.conclusion).toUpperCase()
    if (!state) continue
    counts.total += 1
    if (state === 'SUCCESS' || (state === 'COMPLETED' && text(rec.conclusion).toUpperCase() === 'SUCCESS'))
      counts.passing += 1
    else if (
      state === 'FAILURE' ||
      state === 'ERROR' ||
      state === 'CANCELLED' ||
      state === 'TIMED_OUT' ||
      text(rec.conclusion).toUpperCase() === 'FAILURE'
    )
      counts.failing += 1
    else counts.pending += 1
  }
  return counts
}

export function parsePrSummary(value: unknown): PullRequestSummary | undefined {
  const rec = asRecord(value)
  if (!rec) return undefined
  const number = rec.number
  const title = text(rec.title)
  const state = stateOf(rec.state)
  const head = text(rec.headRefName)
  const base = text(rec.baseRefName)
  const url = text(rec.url)
  if (
    typeof number !== 'number' ||
    !Number.isInteger(number) ||
    number <= 0 ||
    !title ||
    !state ||
    !head ||
    !base ||
    !url
  )
    return undefined
  if (!STATES.has(text(rec.state))) return undefined
  const decision = text(rec.reviewDecision)
  return {
    number,
    title,
    state,
    isDraft: rec.isDraft === true,
    author: authorOf(rec.author),
    headRefName: head,
    baseRefName: base,
    url,
    updatedAt: text(rec.updatedAt),
    ...(DECISIONS.has(decision) ? { reviewDecision: decision as ReviewDecision } : {}),
    checks: summarizeChecks(rec.statusCheckRollup),
    autoMerge: Boolean(asRecord(rec.autoMergeRequest))
  }
}

export function parsePrList(value: unknown): PullRequestSummary[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const row = parsePrSummary(item)
    return row ? [row] : []
  })
}

export function parsePrDetail(value: unknown): PullRequestDetail | undefined {
  const summary = parsePrSummary(value)
  const rec = asRecord(value)
  if (!summary || !rec) return undefined
  const files = Array.isArray(rec.files)
    ? rec.files.flatMap((item) => {
        const file = asRecord(item)
        const path = file ? text(file.path) : ''
        if (!path) return []
        return [
          {
            path,
            additions: typeof file?.additions === 'number' ? file.additions : 0,
            deletions: typeof file?.deletions === 'number' ? file.deletions : 0
          }
        ]
      })
    : []
  return {
    ...summary,
    body: text(rec.body),
    additions: typeof rec.additions === 'number' ? rec.additions : files.reduce((n, f) => n + f.additions, 0),
    deletions: typeof rec.deletions === 'number' ? rec.deletions : files.reduce((n, f) => n + f.deletions, 0),
    files,
    mergeable: text(rec.mergeable) || undefined
  }
}

export type PrReviewKind = 'approve' | 'request-changes' | 'comment'
export type PrMergeMethod = 'merge' | 'squash' | 'rebase'

export const reviewFlag = (kind: PrReviewKind): '--approve' | '--request-changes' | '--comment' =>
  kind === 'approve' ? '--approve' : kind === 'request-changes' ? '--request-changes' : '--comment'

export const mergeFlag = (method: PrMergeMethod): '--merge' | '--squash' | '--rebase' =>
  method === 'squash' ? '--squash' : method === 'rebase' ? '--rebase' : '--merge'

export type PrViewChecks = 'failing' | 'pending' | 'passing'

export interface PrSavedView {
  id: string
  name: string
  builtin?: boolean
  state?: 'open' | 'merged' | 'any'
  draft?: boolean
  authorMe?: boolean
  reviewDecision?: ReviewDecision
  checks?: PrViewChecks
  autoMerge?: boolean
  stacked?: boolean
}

export const BUILTIN_PR_VIEWS: readonly PrSavedView[] = [
  { id: 'open', name: 'Otwarte', builtin: true, state: 'open' },
  { id: 'drafts', name: 'Szkice', builtin: true, state: 'open', draft: true },
  { id: 'mine', name: 'Moje', builtin: true, state: 'open', authorMe: true },
  { id: 'waiting', name: 'Czekają na przegląd', builtin: true, state: 'open', reviewDecision: 'REVIEW_REQUIRED' },
  { id: 'failing', name: 'Nieudane checki', builtin: true, state: 'open', checks: 'failing' },
  { id: 'auto-merge', name: 'Auto-merge', builtin: true, state: 'open', autoMerge: true },
  { id: 'merged', name: 'Ostatnio zmergowane', builtin: true, state: 'merged' },
  { id: 'stacked', name: 'Stosy', builtin: true, state: 'open', stacked: true }
]

export function applyPrView(
  open: PullRequestSummary[],
  merged: PullRequestSummary[],
  view: PrSavedView,
  currentUser?: string
): PullRequestSummary[] {
  const state = view.state ?? 'open'
  const source = state === 'merged' ? merged : state === 'any' ? [...open, ...merged] : open
  const me = currentUser?.toLowerCase()
  return source.filter((pr) => {
    if (view.draft === true && !pr.isDraft) return false
    if (view.draft === false && pr.isDraft) return false
    if (view.authorMe && (!me || pr.author?.toLowerCase() !== me)) return false
    if (view.reviewDecision && pr.reviewDecision !== view.reviewDecision) return false
    if (view.checks === 'failing' && !pr.checks.failing) return false
    if (view.checks === 'pending' && !pr.checks.pending) return false
    if (view.checks === 'passing' && (pr.checks.failing || pr.checks.pending || !pr.checks.total)) return false
    if (view.autoMerge === true && !pr.autoMerge) return false
    if (view.autoMerge === false && pr.autoMerge) return false
    if (view.stacked && !isStackedPullRequest(pr, open)) return false
    return true
  })
}

export const isStackedPullRequest = (pr: PullRequestSummary, all: PullRequestSummary[]): boolean =>
  all.some(
    (other) =>
      other.number !== pr.number && (other.headRefName === pr.baseRefName || other.baseRefName === pr.headRefName)
  )

export interface PrStack {
  items: PullRequestSummary[]
}

export function buildPrStacks(prs: PullRequestSummary[]): PrStack[] {
  const childrenOf = (pr: PullRequestSummary): PullRequestSummary[] =>
    prs.filter((other) => other.number !== pr.number && other.baseRefName === pr.headRefName)
  const parentOf = (pr: PullRequestSummary): PullRequestSummary | undefined =>
    prs.find((other) => other.number !== pr.number && other.headRefName === pr.baseRefName)
  const roots = prs.filter((pr) => !parentOf(pr))
  const pathsFrom = (pr: PullRequestSummary): PullRequestSummary[][] => {
    const kids = childrenOf(pr)
    if (!kids.length) return [[pr]]
    return kids.flatMap((kid) => pathsFrom(kid).map((rest) => [pr].concat(rest)))
  }
  return roots
    .flatMap(pathsFrom)
    .filter((items) => items.length >= 2)
    .map((items) => ({ items }))
}

export const stackContaining = (pr: Pick<PullRequestSummary, 'number'>, stacks: PrStack[]): PrStack | undefined =>
  stacks.find((stack) => stack.items.some((item) => item.number === pr.number))
