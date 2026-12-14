/*
 * What the two Herdr importers share: turning a list of spaces (name, folder, panes) into project items and one
 * session-layout proposal per space, and the guess of which agent a program or a pane label stands for. A folder
 * outside the home folder is listed as blocked, never added.
 */
import path from 'node:path'
import type { SessionPreset, SessionPresetPane, SourceItem, SourceResult } from '@shared/transfer'
import { insideHome } from './files'
import type { ImporterContext } from './types'
import { mt } from '../transfer/mt'

const KINDS: ReadonlySet<string> = new Set(['claude', 'codex', 'cursor', 'gemini', 'opencode', 'copilot'])

const PROGRAMS: Record<string, string> = { 'cursor-agent': 'cursor', agent: 'cursor', gh: 'copilot' }

export function kindOfProgram(program: string | undefined): string {
  const name = path.basename(program ?? '').toLowerCase()
  if (KINDS.has(name)) return name
  return Object.hasOwn(PROGRAMS, name) ? PROGRAMS[name] : 'shell'
}

export function kindOfLabel(label: string | undefined): string {
  const head = (label ?? '').split(/[:\s]/)[0].toLowerCase()
  return KINDS.has(head) ? head : 'shell'
}

export interface SpaceInfo {
  id: string
  name: string
  folder: string
  panes: SessionPresetPane[]
  presetOnly?: boolean
}

const clip = (s: string, n = 80): string => (s.length > n ? s.slice(0, n - 1) + '…' : s)

const presetItem = (source: string, ctx: ImporterContext, s: SpaceInfo, name: string): SourceItem => ({
  id: `preset:${s.id}`,
  kind: 'preset',
  label: name,
  detail: s.panes.map((p) => `${p.tab}: ${p.title} (${p.kind})`).join('; '),
  from: source,
  status: ctx.sink.hasPreset(`${source}:${s.id}`) ? 'exists' : 'new'
})

export function spaceItems(source: string, ctx: ImporterContext, spaces: SpaceInfo[]): SourceItem[] {
  const items: SourceItem[] = []
  for (const s of spaces) {
    const name = clip(s.name || path.basename(s.folder) || s.id)
    if (s.presetOnly) {
      if (s.panes.length) items.push(presetItem(source, ctx, s, name))
      continue
    }
    const outside = !path.isAbsolute(s.folder) || !insideHome(ctx.home, s.folder)
    items.push({
      id: `project:${s.folder}`,
      kind: 'project',
      label: name,
      detail: s.folder,
      from: source,
      status: outside ? 'blocked' : ctx.sink.hasProject(s.folder) ? 'exists' : 'new',
      note: outside ? mt('Folder jest poza Twoim folderem domowym. Dodaj go ręcznie w Projektach.') : undefined
    })
    if (s.panes.length) items.push(presetItem(source, ctx, s, name))
  }
  return items
}

export function applySpaces(source: string, ctx: ImporterContext, spaces: SpaceInfo[], ids: string[]): SourceResult {
  const out: SourceResult = { projects: 0, presets: 0, extensions: 0, skipped: [] }
  const shown = new Map(spaceItems(source, ctx, spaces).map((i) => [i.id, i]))
  for (const id of ids) {
    const item = shown.get(id)
    if (!item || item.status !== 'new') {
      out.skipped.push(id)
      continue
    }
    if (item.kind === 'project') {
      ctx.sink.addProject(item.detail, item.label)
      out.projects++
    } else {
      const s = spaces.find((x) => `preset:${x.id}` === id)
      if (!s) continue
      const preset: SessionPreset = {
        id: `${source}:${s.id}`,
        name: item.label,
        source,
        folder: s.folder,
        panes: s.panes
      }
      ctx.sink.addPreset(preset)
      out.presets++
    }
  }
  return out
}
