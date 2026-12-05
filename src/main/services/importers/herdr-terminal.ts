/*
 * Importer of the Herdr terminal app (read only): ~/.config/herdr/session.json holds workspaces with a name, a
 * working folder and tabs whose panes have a folder and a label such as "codex: docs". Each workspace becomes a
 * project and a layout proposal; the agent of a pane is guessed from the first word of its label. The snapshots
 * folder beside the file is not read. A version this reader does not know is read as far as it is understood, with a
 * warning; a file without a version is refused.
 */
import path from 'node:path'
import type { SessionPresetPane, SourceInfo, SourceResult } from '@shared/transfer'
import { OutsideHome, readJsonFile } from './files'
import { applySpaces, kindOfLabel, spaceItems, type SpaceInfo } from './layout'
import type { Importer, ImporterContext } from './types'
import { mt } from '../transfer/mt'

const SOURCE = 'herdr-terminal'
const KNOWN_VERSION = 3
const rec = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

function read(ctx: ImporterContext): { spaces: SpaceInfo[]; warnings: string[] } {
  const out = { spaces: [] as SpaceInfo[], warnings: [] as string[] }
  let doc: Record<string, unknown> | undefined
  try {
    doc = rec(readJsonFile(ctx.home, path.join(ctx.home, '.config', 'herdr', 'session.json')))
  } catch (error) {
    out.warnings.push(
      error instanceof OutsideHome
        ? mt('Odmowa: plik sesji Herdr wskazuje poza folder domowy.')
        : mt('Plik sesji Herdr jest uszkodzony.')
    )
    return out
  }
  if (!doc || !Array.isArray(doc.workspaces)) return out
  if (typeof doc.version !== 'number') {
    out.warnings.push(mt('Plik sesji Herdr nie ma numeru wersji. Pominięto.'))
    return out
  }
  if (doc.version > KNOWN_VERSION)
    out.warnings.push(
      mt(
        'Plik sesji Herdr ma nowszą wersję ({0}) niż znana ({1}). Odczytano to, co zrozumiałem.',
        doc.version,
        KNOWN_VERSION
      )
    )
  for (const raw of doc.workspaces) {
    const w = rec(raw)
    const folder = str(w?.identity_cwd)
    if (!w || !folder) continue
    const panes: SessionPresetPane[] = []
    let tabNo = 0
    for (const tab of Array.isArray(w.tabs) ? w.tabs : []) {
      const t = rec(tab)
      tabNo++
      const tabName = str(t?.custom_name) || mt('Karta {0}', tabNo)
      for (const [id, pane] of Object.entries(rec(t?.panes) ?? {})) {
        const p = rec(pane)
        const label = str(p?.label)
        panes.push({
          tab: tabName,
          title: label || mt('Panel {0}', id),
          kind: kindOfLabel(label),
          cwd: str(p?.cwd) || folder
        })
      }
    }
    out.spaces.push({
      id: str(w.id) || path.basename(folder),
      name: str(w.custom_name),
      folder: path.resolve(folder),
      panes
    })
  }
  return out
}

export const herdrTerminal: Importer = {
  id: SOURCE,
  get name() {
    return mt('Herdr (terminal)')
  },
  detect(ctx): SourceInfo {
    let found = false
    try {
      found = rec(readJsonFile(ctx.home, path.join(ctx.home, '.config', 'herdr', 'session.json'))) !== undefined
    } catch {
      found = false
    }
    return {
      id: SOURCE,
      name: this.name,
      found,
      detail: found ? '~/.config/herdr/session.json' : mt('Nie znaleziono plików Herdr.')
    }
  },
  preview(ctx) {
    const r = read(ctx)
    return { items: spaceItems(SOURCE, ctx, r.spaces), warnings: r.warnings }
  },
  apply(ctx, ids): SourceResult {
    return applySpaces(SOURCE, ctx, read(ctx).spaces, ids)
  }
}
