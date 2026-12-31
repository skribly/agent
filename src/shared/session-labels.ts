/*
 * Manages labels assigned to agent sessions, including normalisation,
 * toggling, label usage counts, and filtering session lists by label.
 */

export interface LabelledSession {
  id: string
  labels?: readonly string[]
}

export function normaliseLabel(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32)
}

export function normaliseLabels(labels: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of labels) {
    const clean = normaliseLabel(raw)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
  }
  return out.toSorted((a, b) => a.localeCompare(b))
}

export function toggleSessionLabel(labels: readonly string[], rawLabel: string): string[] {
  const target = normaliseLabel(rawLabel)
  if (!target) return normaliseLabels(labels)
  const current = normaliseLabels(labels)
  if (current.includes(target)) {
    return current.filter((label) => label !== target)
  }
  return normaliseLabels([...current, target])
}

export function filterSessionsByLabels<T extends LabelledSession>(
  sessions: readonly T[],
  selectedLabels: readonly string[],
  mode: 'all' | 'any' = 'all'
): T[] {
  const required = normaliseLabels(selectedLabels)
  if (required.length === 0) return [...sessions]

  const out: T[] = []
  for (const session of sessions) {
    const own = new Set(normaliseLabels(session.labels ?? []))
    const matches =
      mode === 'all' ? required.every((label) => own.has(label)) : required.some((label) => own.has(label))
    if (matches) out.push(session)
  }
  return out
}

export function countSessionLabels(sessions: readonly LabelledSession[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const session of sessions) {
    for (const label of normaliseLabels(session.labels ?? [])) {
      counts[label] = (counts[label] ?? 0) + 1
    }
  }
  return counts
}
