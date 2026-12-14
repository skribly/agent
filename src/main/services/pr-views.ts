/*
 * The saved views of the pull requests panel, kept in the app data folder. Built-in views are always present; only
 * custom views and the last selected id per project are written. A new view is saved in the shape it is read back in
 * (the known filters only, never `builtin`), so it looks the same before and after a restart. Nothing here talks to
 * GitHub.
 */
import { randomUUID } from 'node:crypto'
import type { PrSavedView, ReviewDecision, PrViewChecks } from '@shared/pull-request'
import { BUILTIN_PR_VIEWS } from '@shared/pull-request'
import { readJson, writeJson } from '../store'

const FILE = 'pr-views'
const DECISIONS: ReadonlySet<string> = new Set(['CHANGES_REQUESTED', 'APPROVED', 'REVIEW_REQUIRED'])
const CHECKS: ReadonlySet<string> = new Set(['failing', 'pending', 'passing'])

interface StoredProject {
  selected?: string
  custom?: unknown
}

interface StoredFile {
  version?: number
  byProject?: Record<string, StoredProject>
}

export interface PrViewsSnapshot {
  selected: string
  views: PrSavedView[]
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

const parseCustom = (value: unknown): PrSavedView[] => {
  if (!Array.isArray(value)) return []
  const out: PrSavedView[] = []
  for (const entry of value) {
    const rec = asRecord(entry)
    if (!rec) continue
    const id = typeof rec.id === 'string' ? rec.id.trim() : ''
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    if (!id || !name || BUILTIN_PR_VIEWS.some((v) => v.id === id)) continue
    const state = rec.state === 'merged' || rec.state === 'any' || rec.state === 'open' ? rec.state : 'open'
    const decision = typeof rec.reviewDecision === 'string' ? rec.reviewDecision : ''
    const checks = typeof rec.checks === 'string' ? rec.checks : ''
    out.push({
      id,
      name,
      state,
      ...(typeof rec.draft === 'boolean' ? { draft: rec.draft } : {}),
      ...(typeof rec.authorMe === 'boolean' ? { authorMe: rec.authorMe } : {}),
      ...(DECISIONS.has(decision) ? { reviewDecision: decision as ReviewDecision } : {}),
      ...(CHECKS.has(checks) ? { checks: checks as PrViewChecks } : {}),
      ...(typeof rec.autoMerge === 'boolean' ? { autoMerge: rec.autoMerge } : {})
    })
  }
  return out
}

const load = (): Record<string, { selected: string; custom: PrSavedView[] }> => {
  const raw = readJson<StoredFile>(FILE, { version: 1, byProject: {} })
  const byProject = asRecord(raw.byProject) ?? {}
  const out: Record<string, { selected: string; custom: PrSavedView[] }> = {}
  for (const [id, value] of Object.entries(byProject)) {
    const rec = asRecord(value)
    const custom = parseCustom(rec?.custom)
    const selected = typeof rec?.selected === 'string' ? rec.selected : 'open'
    out[id] = { selected, custom }
  }
  return out
}

const save = (all: Record<string, { selected: string; custom: PrSavedView[] }>): void => {
  writeJson(FILE, { version: 1, byProject: all })
}

const entryOf = (
  all: Record<string, { selected: string; custom: PrSavedView[] }>,
  projectId: string
): { selected: string; custom: PrSavedView[] } =>
  typeof projectId === 'string' && Object.hasOwn(all, projectId) ? all[projectId] : { selected: 'open', custom: [] }

const projectOf = (projectId: string): string => {
  if (typeof projectId !== 'string' || !projectId.trim() || projectId === '__proto__') throw new Error('Brak projektu.')
  return projectId
}

const viewsOf = (projectId: string): { selected: string; custom: PrSavedView[] } => entryOf(load(), projectId)

const listOf = (entry: { selected: string; custom: PrSavedView[] }): PrViewsSnapshot => {
  const views = [...BUILTIN_PR_VIEWS, ...entry.custom]
  const selected = views.some((v) => v.id === entry.selected) ? entry.selected : 'open'
  return { selected, views }
}

export const prViews = (projectId: string): PrViewsSnapshot => listOf(viewsOf(projectId))

export const prViewSelect = (projectId: string, id: string): PrViewsSnapshot => {
  projectOf(projectId)
  const all = load()
  const entry = entryOf(all, projectId)
  const next = { ...entry, selected: id }
  all[projectId] = next
  save(all)
  return listOf(next)
}

export const prViewSave = (projectId: string, draft: Omit<PrSavedView, 'id' | 'builtin'>): PrViewsSnapshot => {
  projectOf(projectId)
  const name = draft && typeof draft === 'object' && typeof draft.name === 'string' ? draft.name.trim() : ''
  if (!name) throw new Error('Nazwa widoku jest wymagana.')
  const [view] = parseCustom([{ ...draft, name, id: `view-${randomUUID()}` }])
  if (!view) throw new Error('Nazwa widoku jest wymagana.')
  const all = load()
  const entry = entryOf(all, projectId)
  const next = { selected: view.id, custom: [...entry.custom, view] }
  all[projectId] = next
  save(all)
  return listOf(next)
}

export const prViewDelete = (projectId: string, id: string): PrViewsSnapshot => {
  if (BUILTIN_PR_VIEWS.some((v) => v.id === id)) throw new Error('Wbudowanego widoku nie można usunąć.')
  projectOf(projectId)
  const all = load()
  const entry = entryOf(all, projectId)
  const custom = entry.custom.filter((v) => v.id !== id)
  const selected = entry.selected === id ? 'open' : entry.selected
  const next = { selected, custom }
  all[projectId] = next
  save(all)
  return listOf(next)
}
