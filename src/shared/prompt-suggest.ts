/*
 * Prompt suggestions for the composer of an agent: the saved prompt library, the skills read from the agent-skills
 * CLI, and the ranking that turns what the person typed into a short list.
 *
 * The library lives in the settings store (Settings.prompts). A saved prompt is global or belongs to one project, and
 * normalizePrompts drops anything malformed, cuts titles and texts to their limits and keeps at most LIBRARY_LIMIT
 * entries, newest first, so a hand-edited or imported settings file cannot break the composer.
 *
 * suggestPrompts has three modes. An empty input shows the context starters and then the newest saved prompts, with
 * no option active, so Enter and Tab keep their usual meaning until the person moves with the arrows. A slash with
 * a word and no space lists the project's skills and the agent's commands, the first one active; a skill replaces an
 * agent command of the same name, because it carries the description. Any other text of two or more characters is
 * matched against the saved prompts word by word, again with no option active, so Enter still sends the message;
 * a text of several lines gets no list, so the arrows keep moving the caret.
 * Ties go to the project's own prompts, then to the newer one. The module is pure, so both processes and the tests
 * share it.
 */
import type { AgentCommand } from './types'

export interface SavedPrompt {
  id: string
  title: string
  text: string
  projectId?: string
  updatedAt: string
}

export interface PromptSettings {
  suggestions: boolean
  library: SavedPrompt[]
}

export interface PromptSkill {
  name: string
  title: string
  description: string
}

export interface PromptContext {
  task?: { key: string; title: string; stage: string; dir: string }
  changes: number
  failing?: { title: string; kind: 'terminal' | 'pipeline' }
}

export type SuggestionKind = 'starter' | 'skill' | 'command' | 'saved'

export interface Suggestion {
  id: string
  kind: SuggestionKind
  label: string
  detail?: string
  insert: string
  scope?: 'project' | 'global'
}

export type SuggestMode = 'empty' | 'slash' | 'text' | 'none'

export interface SuggestResult {
  mode: SuggestMode
  items: Suggestion[]
  autoActive: boolean
}

export interface SuggestInput {
  text: string
  prefix?: '/' | '$'
  skills: PromptSkill[]
  commands: AgentCommand[]
  saved: SavedPrompt[]
  starters: Suggestion[]
  projectId?: string
  limit?: number
}

export const TITLE_LIMIT = 120
export const TEXT_LIMIT = 20_000
export const LIBRARY_LIMIT = 300
const SLASH_LIMIT = 60
const LIST_LIMIT = 8
const EMPTY_SAVED = 5

export const DEFAULT_PROMPTS: PromptSettings = { suggestions: true, library: [] }

function clipUnits(text: string, max: number): string {
  const cut = text.slice(0, max)
  const last = cut.charCodeAt(cut.length - 1)
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

export const promptTitle = (text: string): string => {
  const line = text.trim().split('\n')[0]?.trim() ?? ''
  return line.length > 60 ? `${clipUnits(line, 59).trimEnd()}…` : line
}

const byNewest = (a: SavedPrompt, b: SavedPrompt): number => b.updatedAt.localeCompare(a.updatedAt)

function normalizeOne(value: unknown): SavedPrompt | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  const id = str(raw.id).trim()
  const text = clipUnits(str(raw.text), TEXT_LIMIT)
  if (!id || !text.trim()) return undefined
  const title = clipUnits(str(raw.title).trim() || promptTitle(text), TITLE_LIMIT)
  const projectId = str(raw.projectId).trim()
  const updatedAt = str(raw.updatedAt) || new Date(0).toISOString()
  return { id, title, text, ...(projectId ? { projectId } : {}), updatedAt }
}

export function normalizePrompts(value: unknown): PromptSettings {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const seen = new Set<string>()
  const library = (Array.isArray(raw.library) ? raw.library : [])
    .map(normalizeOne)
    .filter((p): p is SavedPrompt => {
      if (!p || seen.has(p.id)) return false
      seen.add(p.id)
      return true
    })
    .toSorted(byNewest)
    .slice(0, LIBRARY_LIMIT)
  return { suggestions: raw.suggestions !== false, library }
}

export function promptsFor(library: SavedPrompt[], projectId?: string): SavedPrompt[] {
  return library
    .filter((p) => !p.projectId || p.projectId === projectId)
    .toSorted((a, b) => Number(Boolean(b.projectId)) - Number(Boolean(a.projectId)) || byNewest(a, b))
}

export interface PromptDraft {
  id?: string
  title: string
  text: string
  projectId?: string
}

export function upsertPrompt(
  library: SavedPrompt[],
  draft: PromptDraft,
  now: string,
  newId: () => string
): SavedPrompt[] {
  const text = clipUnits(draft.text, TEXT_LIMIT)
  if (!text.trim()) throw new Error('Prompt nie może być pusty.')
  const entry: SavedPrompt = {
    id: draft.id || newId(),
    title: clipUnits(draft.title.trim() || promptTitle(text), TITLE_LIMIT),
    text,
    ...(draft.projectId ? { projectId: draft.projectId } : {}),
    updatedAt: now
  }
  const rest = library.filter((p) => p.id !== entry.id)
  return [entry, ...rest].slice(0, LIBRARY_LIMIT)
}

export const removePrompt = (library: SavedPrompt[], id: string): SavedPrompt[] => library.filter((p) => p.id !== id)

interface ManifestRow {
  name?: unknown
  title?: unknown
  description?: unknown
}

interface ProjectRow {
  name?: unknown
  installed?: unknown
  state?: unknown
}

export function projectSkillsFrom(manifest: unknown, project: unknown): PromptSkill[] {
  const skills = (manifest as { skills?: unknown })?.skills
  const rows = (project as { rows?: unknown })?.rows
  if (!Array.isArray(skills) || !Array.isArray(rows)) return []
  const info = new Map<string, ManifestRow>()
  for (const s of skills as ManifestRow[]) if (typeof s?.name === 'string') info.set(s.name, s)
  return (rows as ProjectRow[])
    .filter((r) => typeof r?.name === 'string' && r.installed === true && r.state !== 'disabled')
    .map((r) => {
      const name = r.name as string
      const meta = info.get(name)
      return { name, title: str(meta?.title) || name, description: str(meta?.description) }
    })
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

export const slashQuery = (text: string): string | undefined => /^\/([^\s]*)$/.exec(text)?.[1]

function nameTier(name: string, q: string, extra: string[]): number {
  if (!q) return 0
  const n = name.toLowerCase()
  if (n.startsWith(q)) return 0
  if ((n.split(':').pop() ?? '').startsWith(q)) return 1
  if (n.includes(q)) return 2
  if (extra.some((e) => e.toLowerCase().includes(q))) return 3
  return 9
}

function slashItems(input: SuggestInput, query: string): Suggestion[] {
  const q = query.toLowerCase()
  const prefix = input.prefix ?? '/'
  const skillNames = new Set(input.skills.map((s) => s.name))
  const rows = [
    ...input.skills.map((s, i) => ({
      tier: nameTier(s.name, q, [s.title, s.description]),
      order: i,
      kind: 0,
      item: {
        id: `skill:${s.name}`,
        kind: 'skill' as const,
        label: `${prefix}${s.name}`,
        detail: s.description || s.title,
        insert: `${prefix}${s.name} `
      }
    })),
    ...input.commands
      .filter((c) => !skillNames.has(c.name))
      .map((c, i) => ({
        tier: nameTier(c.name, q, [c.description || '']),
        order: i,
        kind: 1,
        item: {
          id: `command:${c.name}`,
          kind: 'command' as const,
          label: `/${c.name}`,
          detail: c.description,
          insert: `/${c.name} `
        }
      }))
  ]
  return rows
    .filter((r) => r.tier < 9)
    .toSorted((a, b) => a.tier - b.tier || a.kind - b.kind || a.order - b.order)
    .map((r) => r.item)
}

const savedItem = (p: SavedPrompt): Suggestion => ({
  id: `saved:${p.id}`,
  kind: 'saved',
  label: p.title,
  detail: promptTitle(p.text) === p.title ? undefined : promptTitle(p.text),
  insert: p.text,
  scope: p.projectId ? 'project' : 'global'
})

const lowered = new WeakMap<SavedPrompt, { title: string; all: string }>()

function lowerOf(p: SavedPrompt): { title: string; all: string } {
  let hit = lowered.get(p)
  if (!hit) {
    const title = p.title.toLowerCase()
    hit = { title, all: `${title}\n${p.text.toLowerCase()}` }
    lowered.set(p, hit)
  }
  return hit
}

function savedTier(p: SavedPrompt, query: string, words: string[]): number {
  const { title, all } = lowerOf(p)
  if (title.startsWith(query)) return 0
  if (title.includes(query)) return 1
  if (words.every((w) => title.includes(w))) return 2
  if (words.every((w) => all.includes(w))) return 3
  return 9
}

function textItems(input: SuggestInput, text: string): Suggestion[] {
  const query = text.trim().toLowerCase().replace(/\s+/g, ' ')
  const words = query.split(' ').filter(Boolean)
  return promptsFor(input.saved, input.projectId)
    .filter((p) => p.text.trim() !== text.trim())
    .map((p, order) => ({ p, order, tier: savedTier(p, query, words) }))
    .filter((r) => r.tier < 9)
    .toSorted((a, b) => a.tier - b.tier || a.order - b.order)
    .map((r) => savedItem(r.p))
}

export function suggestPrompts(input: SuggestInput): SuggestResult {
  const { text } = input
  if (!text.trim()) {
    const saved = promptsFor(input.saved, input.projectId).slice(0, EMPTY_SAVED).map(savedItem)
    const items = [...input.starters, ...saved].slice(0, input.limit ?? LIST_LIMIT)
    return { mode: items.length ? 'empty' : 'none', items, autoActive: false }
  }
  const query = slashQuery(text)
  if (query !== undefined) {
    const items = slashItems(input, query).slice(0, input.limit ?? SLASH_LIMIT)
    return { mode: 'slash', items, autoActive: items.length > 0 }
  }
  if (text.trim().length < 2 || text.includes('\n')) return { mode: 'none', items: [], autoActive: false }
  const items = textItems(input, text).slice(0, input.limit ?? LIST_LIMIT)
  return { mode: items.length ? 'text' : 'none', items, autoActive: false }
}
