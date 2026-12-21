/*
 * Own labels of a task: words the person puts on a task to find it again, kept in the app's data folder and never sent to
 * a tracker. Pure helpers: cleaning what is typed, the key of a task, and the filter of a list by one label.
 */

import { clipUnits } from './clip'

export const MAX_LABELS = 10
export const MAX_LABEL_LENGTH = 24

export type TaskLabels = Record<string, string[]>

export const labelKey = (trackerId: string, key: string): string => `${trackerId}:${key}`

export function cleanLabels(input: string | string[]): string[] {
  const list = Array.isArray(input) ? input : input.split(/[,\n]/)
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const label = clipUnits(String(raw).replace(/\s+/g, ' ').trim(), MAX_LABEL_LENGTH).trim()
    const id = label.toLowerCase()
    if (!label || seen.has(id)) continue
    seen.add(id)
    out.push(label)
    if (out.length >= MAX_LABELS) break
  }
  return out
}

export function labelCounts(all: TaskLabels): Array<{ label: string; count: number }> {
  const counts = new Map<string, { label: string; count: number }>()
  for (const labels of Object.values(all))
    for (const label of labels) {
      const id = label.toLowerCase()
      const hit = counts.get(id)
      if (hit) hit.count++
      else counts.set(id, { label, count: 1 })
    }
  return [...counts.values()].toSorted((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}

export function hasLabel(all: TaskLabels, trackerId: string, key: string, label: string): boolean {
  if (!label) return true
  return (all[labelKey(trackerId, key)] || []).some((l) => l.toLowerCase() === label.toLowerCase())
}
