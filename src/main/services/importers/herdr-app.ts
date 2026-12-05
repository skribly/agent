/*
 * Importer of the Herdr desktop app (read only). Its layout lives in the document store of herdr-core
 * (~/.local/state/herdr-core/<core>/docs.json: spaces with a folder, tabs and a tree of blocks that point at
 * terminals) and terminals.json beside it (the program and folder each terminal runs); ~/.config/herdr-core is
 * checked for the same files. The launcher entries of ~/.config/herdr-app/shared.json ("new-menu.agents") and the
 * template name a terminal carries become session presets. A space becomes a project and a layout proposal; only the
 * program of a terminal is kept, never its arguments (they can hold a task text or a token). Layout version above
 * the one this reader was written against is read as far as it is understood, with a warning.
 */
import path from 'node:path'
import type { SessionPresetPane, SourceInfo, SourceResult } from '@shared/transfer'
import { OutsideHome, listDir, readJsonFile } from './files'
import { applySpaces, kindOfProgram, spaceItems, type SpaceInfo } from './layout'
import type { Importer, ImporterContext } from './types'
import { mt } from '../transfer/mt'

const SOURCE = 'herdr-app'
const KNOWN_VERSION = 30
const rec = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

const coreDirs = (home: string): string[] => {
  const out: string[] = []
  for (const base of [path.join(home, '.local', 'state', 'herdr-core'), path.join(home, '.config', 'herdr-core')])
    for (const name of listDir(home, base)) out.push(path.join(base, name))
  return out
}

function terminalIds(node: unknown, out: string[] = [], depth = 0): string[] {
  const r = rec(node)
  if (!r || depth > 40) return out
  const terminal = str(rec(r.content)?.terminal)
  if (terminal) out.push(terminal)
  if (Array.isArray(r.children)) for (const c of r.children) terminalIds(c, out, depth + 1)
  return out
}

interface Read {
  spaces: SpaceInfo[]
  launchers: Array<{ id: string; name: string; kind: string }>
  warnings: string[]
}

function read(ctx: ImporterContext): Read {
  const out: Read = { spaces: [], launchers: [], warnings: [] }
  let dirs: string[] = []
  try {
    dirs = coreDirs(ctx.home)
  } catch {
    out.warnings.push(mt('Odmowa: folder Herdr wskazuje poza folder domowy.'))
  }
  for (const dir of dirs) {
    let docs: unknown
    let terminals: Record<string, unknown> = {}
    try {
      docs = readJsonFile(ctx.home, path.join(dir, 'docs.json'))
      terminals = rec(rec(readJsonFile(ctx.home, path.join(dir, 'terminals.json')))?.terminals) ?? {}
    } catch (error) {
      out.warnings.push(
        error instanceof OutsideHome
          ? mt('Odmowa: {0} wskazuje poza folder domowy.', path.basename(dir))
          : mt('Nie da się odczytać plików w {0}.', path.basename(dir))
      )
      continue
    }
    const value = rec(rec(rec(docs)?.['herdr-app'])?.value)
    const version = rec(rec(docs)?.['herdr-app'])?.version
    if (!value || !Array.isArray(value.spaces)) continue
    if (typeof version !== 'number') {
      out.warnings.push(mt('Układ Herdr nie ma numeru wersji. Pominięto.'))
      continue
    }
    if (version > KNOWN_VERSION)
      out.warnings.push(
        mt('Układ Herdr ma nowszą wersję ({0}) niż znana ({1}). Odczytano to, co zrozumiałem.', version, KNOWN_VERSION)
      )
    const byAddress = new Map<string, Record<string, unknown>>()
    for (const t of Object.values(terminals)) {
      const r = rec(t)
      if (r && str(r.address)) byAddress.set(str(r.address), r)
    }
    for (const raw of value.spaces) {
      const space = rec(raw)
      if (!space || !str(space.folder)) continue
      const panes: SessionPresetPane[] = []
      for (const tab of Array.isArray(space.tabs) ? space.tabs : []) {
        const t = rec(tab)
        const tabName = str(t?.name) || mt('Karta {0}', new Set(panes.map((p) => p.tab)).size + 1)
        for (const id of terminalIds(t?.root)) {
          const term = byAddress.get(id)
          const argv = Array.isArray(term?.argv) ? (term.argv as unknown[]) : []
          const labels = rec(term?.labels)
          const cwd = str(term?.cwd) || str(space.folder)
          panes.push({
            tab: tabName,
            title: str(term?.name) || str(labels?.task) || path.basename(cwd) || id,
            kind: kindOfProgram(str(argv[0])),
            cwd
          })
        }
      }
      out.spaces.push({
        id: str(space.id) || path.basename(str(space.folder)),
        name: str(space.name),
        folder: path.resolve(str(space.folder)),
        panes
      })
    }
    const templates = new Map<string, SessionPresetPane[]>()
    for (const t of byAddress.values()) {
      const name = str(t.template)
      if (!name) continue
      const argv = Array.isArray(t.argv) ? (t.argv as unknown[]) : []
      const list = templates.get(name) ?? []
      list.push({ tab: name, title: str(t.name) || name, kind: kindOfProgram(str(argv[0])), cwd: str(t.cwd) })
      templates.set(name, list)
    }
    for (const [name, panes] of templates)
      out.spaces.push({
        id: `template-${name}`.slice(0, 60),
        name: mt('Szablon {0}', name),
        folder: panes[0].cwd,
        panes,
        presetOnly: true
      })
  }
  try {
    const shared = rec(readJsonFile(ctx.home, path.join(ctx.home, '.config', 'herdr-app', 'shared.json')))
    const menu = rec(shared?.['new-menu.agents'])
    for (const list of Object.values(menu ?? {}))
      for (const entry of Array.isArray(list) ? list : []) {
        const e = rec(entry)
        const run = Array.isArray(e?.run) ? (e.run as unknown[]) : []
        if (!e || !str(e.key) || !str(e.name) || !str(run[0]) || e.installed === false) continue
        out.launchers.push({ id: str(e.key), name: str(e.name), kind: kindOfProgram(str(run[0])) })
      }
  } catch {
    out.warnings.push(mt('Nie da się odczytać menu agentów Herdr.'))
  }
  return out
}

const launcherSpaces = (r: Read, home: string): SpaceInfo[] =>
  r.launchers.map((l): SpaceInfo => ({
    id: `launcher-${l.id}`,
    name: mt('Herdr: {0}', l.name),
    folder: home,
    panes: [{ tab: l.name, title: l.name, kind: l.kind, cwd: home }],
    presetOnly: true
  }))

export const herdrApp: Importer = {
  id: SOURCE,
  get name() {
    return mt('Herdr (aplikacja)')
  },
  detect(ctx): SourceInfo {
    const found = (() => {
      try {
        return coreDirs(ctx.home).some((d) => readJsonFile(ctx.home, path.join(d, 'docs.json')) !== undefined)
      } catch {
        return false
      }
    })()
    return {
      id: SOURCE,
      name: this.name,
      found,
      detail: found ? '~/.local/state/herdr-core, ~/.config/herdr-app' : mt('Nie znaleziono plików Herdr.')
    }
  },
  preview(ctx) {
    const r = read(ctx)
    return { items: spaceItems(SOURCE, ctx, [...r.spaces, ...launcherSpaces(r, ctx.home)]), warnings: r.warnings }
  },
  apply(ctx, ids): SourceResult {
    const r = read(ctx)
    return applySpaces(SOURCE, ctx, [...r.spaces, ...launcherSpaces(r, ctx.home)], ids)
  }
}
