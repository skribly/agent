/*
 * Labels of a project: names with a colour that the person puts on a task, a TODO item or a pipeline. They are kept in the
 * project's configuration (so they travel with the project's settings in an export), never sent to a tracker. A colour is
 * one of the kit's tones (readable in every theme because the kit makes it so) or a custom hex colour that is accepted only
 * when it stands out from the surface of every theme by 3:1, the contrast WCAG asks of a non-text mark. A typed colour is
 * read by parseHex (with or without '#', three or six digits, any case), and the text on a custom colour is black or
 * white, whichever contrasts more (textOn; one of the two always reaches 4.5:1). Pure helpers: the cleaning of what is
 * stored or imported, create, rename, recolour, delete, assign, filter and group.
 */
import { tokens } from '@skribly/ui/tokens'
import { contrast } from './themes'

export const LABEL_TONES = ['neutral', 'accent', 'ok', 'warn', 'danger', 'info'] as const
export type LabelTone = (typeof LABEL_TONES)[number]

export const MAX_LABEL_DEFS = 40
export const MAX_LABEL_NAME = 24
export const MAX_ITEM_LABELS = 10
export const MIN_MARK_CONTRAST = 3

export interface LabelDef {
  id: string
  name: string
  color: LabelTone | string
}

export interface ProjectLabels {
  defs: LabelDef[]
  items: Record<string, string[]>
}

export const EMPTY_LABELS: ProjectLabels = { defs: [], items: {} }

export const taskItemKey = (trackerId: string, key: string): string => `task:${trackerId}:${key}`
export const todoItemKey = (file: string, text: string): string => `todo:${file}:${text.replace(/\s+/g, ' ').trim()}`
export const pipelineItemKey = (id: string): string => `pipeline:${id}`

export const isTone = (color: string): color is LabelTone => (LABEL_TONES as readonly string[]).includes(color)
export const isHex = (color: string): boolean => /^#[0-9a-f]{6}$/i.test(color)

export function parseHex(raw: string): string | undefined {
  const digits = raw.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{6}$/.test(digits)) return `#${digits}`
  if (/^[0-9a-f]{3}$/.test(digits)) return `#${[...digits].map((d) => d + d).join('')}`
  return undefined
}

export const LABEL_TEXT_DARK = '#000000'
export const LABEL_TEXT_LIGHT = '#ffffff'

export function textOn(color: string): string {
  const hex = parseHex(color) ?? LABEL_TEXT_LIGHT
  return contrast(hex, LABEL_TEXT_DARK) >= contrast(hex, LABEL_TEXT_LIGHT) ? LABEL_TEXT_DARK : LABEL_TEXT_LIGHT
}

const THEMES = ['light', 'dark', 'contrast'] as const

const surfaces = (theme: (typeof THEMES)[number]): string[] => {
  const t = tokens[theme]
  return [t.bg, t.surface, t.sunken]
}

export interface ColourCheck {
  ok: boolean
  lowest: number
  theme: (typeof THEMES)[number]
}

export function checkColour(color: string): ColourCheck {
  if (isTone(color)) return { ok: true, lowest: Infinity, theme: 'light' }
  let lowest = Infinity
  let theme: ColourCheck['theme'] = 'light'
  if (isHex(color))
    for (const name of THEMES)
      for (const surface of surfaces(name)) {
        const c = contrast(color, surface)
        if (c < lowest) {
          lowest = c
          theme = name
        }
      }
  else lowest = 0
  return { ok: lowest >= MIN_MARK_CONTRAST, lowest, theme }
}

export function toneTextContrast(tone: LabelTone, theme: (typeof THEMES)[number]): number {
  const t = tokens[theme]
  if (tone === 'neutral') return contrast(t.fg, t.sunken)
  const text = tone === 'accent' ? t['accent-text'] : t[tone]
  return contrast(text, t[`${tone}-soft` as 'accent-soft'])
}

export const cleanName = (raw: unknown): string =>
  String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LABEL_NAME)
    .trim()

const cleanColour = (raw: unknown): string => {
  const c = String(raw ?? '').trim()
  if (isTone(c)) return c
  const hex = parseHex(c)
  return hex && checkColour(hex).ok ? hex : 'neutral'
}

export function sanitizeLabels(raw: unknown): ProjectLabels {
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const defs: LabelDef[] = []
  const names = new Set<string>()
  if (Array.isArray(rec.defs))
    for (const d of rec.defs) {
      if (!d || typeof d !== 'object') continue
      const o = d as Record<string, unknown>
      const id = String(o.id ?? '').slice(0, 40)
      const name = cleanName(o.name)
      if (!id || !name || names.has(name.toLowerCase()) || defs.some((x) => x.id === id)) continue
      names.add(name.toLowerCase())
      defs.push({ id, name, color: cleanColour(o.color) })
      if (defs.length >= MAX_LABEL_DEFS) break
    }
  const known = new Set(defs.map((d) => d.id))
  const items: Record<string, string[]> = {}
  const src = rec.items && typeof rec.items === 'object' && !Array.isArray(rec.items) ? rec.items : {}
  for (const [key, value] of Object.entries(src as Record<string, unknown>)) {
    const ids = Array.isArray(value) ? [...new Set(value.map(String).filter((id) => known.has(id)))] : []
    if (ids.length) items[key.slice(0, 400)] = ids.slice(0, MAX_ITEM_LABELS)
  }
  return { defs, items }
}

export type LabelResult =
  { ok: true; labels: ProjectLabels; id: string } | { ok: false; error: 'name' | 'duplicate' | 'colour' | 'limit' }

const newId = (labels: ProjectLabels): string => {
  let n = labels.defs.length + 1
  while (labels.defs.some((d) => d.id === `l${n}`)) n++
  return `l${n}`
}

export function createLabel(labels: ProjectLabels, nameRaw: string, color: string): LabelResult {
  const name = cleanName(nameRaw)
  if (!name) return { ok: false, error: 'name' }
  if (labels.defs.some((d) => d.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: 'duplicate' }
  if (labels.defs.length >= MAX_LABEL_DEFS) return { ok: false, error: 'limit' }
  const colour = isTone(color) ? color : (parseHex(color) ?? color)
  if (!isTone(colour) && !checkColour(colour).ok) return { ok: false, error: 'colour' }
  const id = newId(labels)
  return { ok: true, id, labels: { ...labels, defs: [...labels.defs, { id, name, color: colour }] } }
}

export function updateLabel(labels: ProjectLabels, id: string, patch: { name?: string; color?: string }): LabelResult {
  const def = labels.defs.find((d) => d.id === id)
  if (!def) return { ok: false, error: 'name' }
  const name = patch.name === undefined ? def.name : cleanName(patch.name)
  if (!name) return { ok: false, error: 'name' }
  if (labels.defs.some((d) => d.id !== id && d.name.toLowerCase() === name.toLowerCase()))
    return { ok: false, error: 'duplicate' }
  const color =
    patch.color === undefined ? def.color : isTone(patch.color) ? patch.color : (parseHex(patch.color) ?? patch.color)
  if (!isTone(color) && !checkColour(color).ok) return { ok: false, error: 'colour' }
  return { ok: true, id, labels: { ...labels, defs: labels.defs.map((d) => (d.id === id ? { id, name, color } : d)) } }
}

export function deleteLabel(labels: ProjectLabels, id: string): ProjectLabels {
  const items: Record<string, string[]> = {}
  for (const [key, ids] of Object.entries(labels.items)) {
    const rest = ids.filter((x) => x !== id)
    if (rest.length) items[key] = rest
  }
  return { defs: labels.defs.filter((d) => d.id !== id), items }
}

export function setItemLabels(labels: ProjectLabels, itemKey: string, ids: string[]): ProjectLabels {
  const known = new Set(labels.defs.map((d) => d.id))
  const clean = [...new Set(ids)].filter((id) => known.has(id)).slice(0, MAX_ITEM_LABELS)
  const items = { ...labels.items }
  if (clean.length) items[itemKey] = clean
  else delete items[itemKey]
  return { ...labels, items }
}

export function toggleItemLabel(labels: ProjectLabels, itemKey: string, id: string): ProjectLabels {
  const have = labels.items[itemKey] || []
  return setItemLabels(labels, itemKey, have.includes(id) ? have.filter((x) => x !== id) : [...have, id])
}

export function labelsOf(labels: ProjectLabels, itemKey: string): LabelDef[] {
  const ids = labels.items[itemKey] || []
  return ids.map((id) => labels.defs.find((d) => d.id === id)).filter((d): d is LabelDef => Boolean(d))
}

export function matchesLabel(labels: ProjectLabels, itemKey: string, filter: string): boolean {
  if (!filter) return true
  const ids = labels.items[itemKey] || []
  return filter === 'none' ? ids.length === 0 : ids.includes(filter)
}

export function labelUsage(labels: ProjectLabels): Array<LabelDef & { count: number }> {
  const count = new Map<string, number>()
  for (const ids of Object.values(labels.items)) for (const id of ids) count.set(id, (count.get(id) || 0) + 1)
  return labels.defs.map((d) => ({ ...d, count: count.get(d.id) || 0 }))
}

export interface LabelGroup<T> {
  id: string
  name: string
  items: T[]
}

export function groupByLabel<T>(labels: ProjectLabels, list: T[], keyOf: (item: T) => string): LabelGroup<T>[] {
  const groups: LabelGroup<T>[] = labels.defs.map((d) => ({ id: d.id, name: d.name, items: [] }))
  const none: LabelGroup<T> = { id: 'none', name: '', items: [] }
  for (const item of list) {
    const ids = labels.items[keyOf(item)] || []
    if (!ids.length) none.items.push(item)
    for (const id of ids) groups.find((g) => g.id === id)?.items.push(item)
  }
  return [...groups, none].filter((g) => g.items.length)
}

export const labelNames = (labels: ProjectLabels, itemKey: string): string =>
  labelsOf(labels, itemKey)
    .map((d) => d.name)
    .join(', ')

export function migrateLegacyLabels(
  current: ProjectLabels | undefined,
  legacy: Record<string, string[]>
): ProjectLabels {
  let labels = sanitizeLabels(current)
  for (const [id, words] of Object.entries(legacy)) {
    const ids: string[] = []
    for (const word of words) {
      let def = labels.defs.find((d) => d.name.toLowerCase() === cleanName(word).toLowerCase())
      if (!def) {
        const made = createLabel(labels, word, 'neutral')
        if (!made.ok) continue
        labels = made.labels
        def = labels.defs.find((d) => d.id === made.id)
      }
      if (def) ids.push(def.id)
    }
    labels = setItemLabels(labels, `task:${id}`, [...(labels.items[`task:${id}`] || []), ...ids])
  }
  return labels
}
