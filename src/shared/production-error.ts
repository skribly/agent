/*
 * Pure helpers for a grouped production error: parse the report, pick files from a stack, and suggest a commit range
 * that may have introduced it. The main-process service reads git history and may open a draft pull request; this file
 * only ranks commits, so it is easy to test. Nothing here merges a branch.
 */
export interface ProductionError {
  title: string
  message: string
  fingerprint?: string
  firstSeen?: string
  stack?: string
}

export interface RankedCommit {
  hash: string
  subject: string
  date: string
  author: string
  reasons: string[]
  score: number
}

export interface CommitRange {
  from?: string
  to?: string
  commits: RankedCommit[]
}

export interface CommitForRanking {
  hash: string
  subject: string
  date: string
  author: string
  files?: string[]
}

const MAX_TITLE = 200
const MAX_MESSAGE = 4000
const MAX_STACK = 8000

export function parseProductionError(input: unknown): ProductionError | undefined {
  if (typeof input === 'string') {
    const text = input.trim()
    if (!text) return
    const [first, ...rest] = text.split(/\n/)
    return parseProductionError({
      title: (first || text).slice(0, MAX_TITLE),
      message: (rest.join('\n') || text).slice(0, MAX_MESSAGE),
      stack: text.slice(0, MAX_STACK)
    })
  }
  if (!input || typeof input !== 'object') return
  const row = input as {
    title?: unknown
    message?: unknown
    fingerprint?: unknown
    firstSeen?: unknown
    stack?: unknown
  }
  const title = typeof row.title === 'string' ? row.title.trim().slice(0, MAX_TITLE) : ''
  const message = typeof row.message === 'string' ? row.message.trim().slice(0, MAX_MESSAGE) : ''
  if (!title && !message) return
  const error: ProductionError = { title: title || message.slice(0, MAX_TITLE), message: message || title }
  if (typeof row.fingerprint === 'string' && row.fingerprint.trim())
    error.fingerprint = row.fingerprint.trim().slice(0, 64)
  if (typeof row.firstSeen === 'string' && Number.isFinite(Date.parse(row.firstSeen))) {
    error.firstSeen = new Date(row.firstSeen).toISOString()
  }
  if (typeof row.stack === 'string' && row.stack.trim()) error.stack = row.stack.trim().slice(0, MAX_STACK)
  return error
}

export function filesFromStack(stack: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const pattern =
    /(?:^|[(\s])((?:[A-Za-z]:)?(?:[\w./-]+)\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rb|php|java|kt|rs|cs))(?::\d+)?/gm
  for (const match of stack.matchAll(pattern)) {
    const file = (match[1] || '').replace(/\\/g, '/')
    if (!file || seen.has(file)) continue
    seen.add(file)
    out.push(file)
    if (out.length >= 12) break
  }
  return out
}

const tokensOf = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((token) => token.length >= 4)

export function suggestCommitRange(commits: CommitForRanking[], error: ProductionError): CommitRange {
  const files = filesFromStack(error.stack || error.message)
  const tokens = [...new Set([...tokensOf(error.title), ...tokensOf(error.message)])]
  const seenAt = error.firstSeen ? Date.parse(error.firstSeen) : Number.NaN
  const ranked: RankedCommit[] = []
  for (const commit of commits) {
    const reasons: string[] = []
    let score = 0
    const date = Date.parse(commit.date)
    if (Number.isFinite(seenAt) && Number.isFinite(date)) {
      const delta = seenAt - date
      if (delta >= 0 && delta <= 7 * 24 * 60 * 60 * 1000) {
        score += 3
        reasons.push('w oknie 7 dni przed pierwszym wystąpieniem')
      }
    }
    const hitFiles = (commit.files || []).filter((file) =>
      files.some((path) => file.replace(/\\/g, '/').endsWith(path) || path.endsWith(file.replace(/\\/g, '/')))
    )
    if (hitFiles.length) {
      score += 4
      reasons.push(`pliki ze stosu: ${hitFiles.slice(0, 3).join(', ')}`)
    }
    const subjectTokens = tokensOf(commit.subject)
    const overlap = tokens.filter(
      (token) => subjectTokens.includes(token) || commit.subject.toLowerCase().includes(token)
    )
    if (overlap.length) {
      score += overlap.length
      reasons.push(`zbieżność z komunikatem: ${overlap.slice(0, 3).join(', ')}`)
    }
    if (!hitFiles.length && !overlap.length) continue
    ranked.push({
      hash: commit.hash,
      subject: commit.subject,
      date: commit.date,
      author: commit.author,
      reasons,
      score
    })
  }
  const commitsOut = ranked
    .toSorted((a, b) => b.score - a.score || Date.parse(b.date) - Date.parse(a.date))
    .slice(0, 12)
  const dated = commitsOut.toSorted((a, b) => Date.parse(a.date) - Date.parse(b.date))
  return { from: dated[0]?.hash, to: dated[dated.length - 1]?.hash, commits: commitsOut }
}

export function fingerprintOf(error: ProductionError): string {
  if (error.fingerprint) return error.fingerprint
  const raw = `${error.title}\n${error.message}`.slice(0, 200)
  let hash = 0
  for (const char of raw) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return hash.toString(16).padStart(8, '0')
}

export function draftPrTitle(error: ProductionError): string {
  return `Fix production error: ${error.title}`.slice(0, 80)
}

export function draftPrBody(error: ProductionError, range: CommitRange): string {
  const lines = [
    `## Cause`,
    error.message || error.title,
    '',
    '## Suspected commit range',
    range.from && range.to ? `\`${range.from.slice(0, 7)}\`…\`${range.to.slice(0, 7)}\`` : 'No range found.',
    ...range.commits.map(
      (commit) => `- \`${commit.hash.slice(0, 7)}\` ${commit.subject} (${commit.reasons.join('; ')})`
    ),
    '',
    '## Proposed fix',
    'The agent investigates the range above and proposes a fix. This pull request is a draft; nothing merges without review.'
  ]
  if (error.stack) {
    lines.splice(3, 0, '', '```', error.stack.slice(0, 1500), '```', '')
  }
  return lines.join('\n')
}
