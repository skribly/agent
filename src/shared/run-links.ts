/*
 * Pure helpers for linking a pipeline run to a subject (a task, a pull request or a session) and to tags, so the run
 * can be found from them. The main-process service only stores what these helpers accept.
 */
export const RUN_SUBJECT_KINDS = ['task', 'pull-request', 'session'] as const
export type RunSubjectKind = (typeof RUN_SUBJECT_KINDS)[number]

export interface RunSubject {
  kind: RunSubjectKind
  id: string
  label?: string
}

export const MAX_RUN_TAGS = 8
export const MAX_TAG_LENGTH = 32
export const MAX_SUBJECT_ID = 200
export const MAX_SUBJECT_LABEL = 80

const isKind = (value: unknown): value is RunSubjectKind =>
  typeof value === 'string' && (RUN_SUBJECT_KINDS as readonly string[]).includes(value)

export function parsePrNumber(value: string): string | undefined {
  const trimmed = value.trim()
  const url = trimmed.match(/\/pull\/(\d+)(?:\b|$)/i)
  if (url) return url[1]
  const hash = trimmed.match(/#(\d+)\s*$/)
  if (hash) return hash[1]
  if (/^\d+$/.test(trimmed)) return trimmed
  return undefined
}

export function subjectId(kind: RunSubjectKind, value: string): string | undefined {
  const trimmed = value.trim().replace(/\s+/g, ' ')
  if (!trimmed || trimmed.length > MAX_SUBJECT_ID) return
  if (kind === 'pull-request') return parsePrNumber(trimmed) ?? trimmed
  return trimmed
}

export function parseSubject(input: unknown): RunSubject | undefined {
  if (!input || typeof input !== 'object') return
  const row = input as { kind?: unknown; id?: unknown; label?: unknown }
  if (!isKind(row.kind) || typeof row.id !== 'string') return
  const id = subjectId(row.kind, row.id)
  if (!id) return
  const label = typeof row.label === 'string' ? row.label.trim().replace(/\s+/g, ' ').slice(0, MAX_SUBJECT_LABEL) : ''
  const subject: RunSubject = { kind: row.kind, id }
  if (label) subject.label = label
  return subject
}

export function parseTags(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[,;\n]/) : []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const tag = item.trim().replace(/\s+/g, ' ')
    if (!tag || tag.length > MAX_TAG_LENGTH) continue
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(tag)
    if (out.length >= MAX_RUN_TAGS) break
  }
  return out
}

export function sameSubject(left: RunSubject, right: RunSubject): boolean {
  if (left.kind !== right.kind) return false
  if (left.kind === 'pull-request') {
    const a = parsePrNumber(left.id) ?? left.id.toLowerCase()
    const b = parsePrNumber(right.id) ?? right.id.toLowerCase()
    return a === b
  }
  return left.id.toLowerCase() === right.id.toLowerCase()
}

export function runMatches(
  run: { goal?: string; tags?: string[]; subject?: RunSubject },
  filter: { subject?: RunSubject; tag?: string; query?: string }
): boolean {
  if (filter.subject && (!run.subject || !sameSubject(run.subject, filter.subject))) return false
  if (filter.tag) {
    const key = filter.tag.trim().toLowerCase()
    if (!key || !(run.tags ?? []).some((tag) => tag.toLowerCase() === key)) return false
  }
  const query = filter.query?.trim().toLowerCase()
  if (!query) return true
  const hay = [run.goal, ...(run.tags ?? []), run.subject?.kind, run.subject?.id, run.subject?.label]
    .filter((part): part is string => !!part)
    .join(' ')
    .toLowerCase()
  return hay.includes(query)
}

export function filterRuns<T extends { goal?: string; tags?: string[]; subject?: RunSubject }>(
  runs: T[],
  filter: { subject?: RunSubject; tag?: string; query?: string }
): T[] {
  return runs.filter((run) => runMatches(run, filter))
}

export function subjectLabel(subject: RunSubject): string {
  if (subject.label) return subject.label
  if (subject.kind === 'pull-request') return `#${parsePrNumber(subject.id) ?? subject.id}`
  return subject.id
}
