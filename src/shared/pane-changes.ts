/*
 * The change preview beside a pane: the files its working folder changed, with added and removed lines. Pure helpers that
 * turn `git status` entries and `git diff --numstat` output into one short list, largest change first.
 */
import type { GitFile } from './types'

export interface PaneChange {
  path: string
  kind: GitFile['kind']
  added: number
  deleted: number
  binary?: boolean
}

export interface PaneChanges {
  branch: string
  files: PaneChange[]
  more: number
}

export interface PaneDiff {
  original: string
  modified: string
  language: string
  binary?: boolean
}

export const PANE_CHANGE_LIMIT = 40

export function parseNumstat(text: string): Map<string, { added: number; deleted: number; binary?: boolean }> {
  const out = new Map<string, { added: number; deleted: number; binary?: boolean }>()
  for (const line of text.split('\n')) {
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line)
    if (!m) continue
    const name = m[3].includes(' => ')
      ? m[3].replace(/^(.*)\{.* => (.*)\}(.*)$/, '$1$2$3').replace(/^.* => /, '')
      : m[3]
    out.set(
      name.replace(/\/\//g, '/'),
      m[1] === '-' ? { added: 0, deleted: 0, binary: true } : { added: Number(m[1]), deleted: Number(m[2]) }
    )
  }
  return out
}

export function paneChanges(branch: string, files: GitFile[], numstat: string): PaneChanges {
  const stats = parseNumstat(numstat)
  const seen = new Set<string>()
  const list: PaneChange[] = []
  for (const f of files) {
    if (seen.has(f.path)) continue
    seen.add(f.path)
    const s = stats.get(f.path)
    list.push({
      path: f.path,
      kind: f.kind,
      added: s?.added ?? 0,
      deleted: s?.deleted ?? 0,
      ...(s?.binary ? { binary: true } : {})
    })
  }
  list.sort((a, b) => b.added + b.deleted - (a.added + a.deleted) || a.path.localeCompare(b.path))
  return { branch, files: list.slice(0, PANE_CHANGE_LIMIT), more: Math.max(0, list.length - PANE_CHANGE_LIMIT) }
}
