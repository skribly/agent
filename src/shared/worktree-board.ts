/*
 * The model of the Worktrees view, shared by the main process, the interface and the demo: one row per git worktree
 * of every project in the app, the rules that decide whether a row may be removed, the filters of the view, the pure
 * helper that merges open chat sessions onto the rows and the parser of `git status --porcelain=v2 --branch -z` that
 * gives the state of one tree in a single call.
 *
 * Removal is the one dangerous action of the view, so the rules live here once and both sides apply them: the
 * interface to show why the button is off, the main process again right before it runs `git worktree remove`. A row
 * may go only when it is not the main folder, not locked, its folder exists, it has no changed or untracked file, its
 * branch (or detached commit) is merged into the main branch or pushed with nothing left to push, and no pane or open
 * chat of the app works in it. An unknown value (a status that could not be read) always refuses. No logic here
 * touches Node.
 */

export interface WorktreePane {
  id: string
  title: string
  agent?: string
  kind: string
}

export interface WorktreeChat {
  id: string
  agent: string
  cwd: string
  title: string
  busy?: boolean
  archived?: unknown
}

export interface WorktreeCommit {
  hash: string
  subject: string
  time: number
}

export interface WorktreeRow {
  projectId: string
  projectName: string
  path: string
  branch: string
  detached: boolean
  main: boolean
  locked: boolean
  missing: boolean
  head: string
  commit?: WorktreeCommit
  upstream?: string
  ahead?: number
  behind?: number
  mainBranch?: string
  aheadMain?: number
  behindMain?: number
  changes: number | null
  merged: boolean
  pushed: boolean
  panes: WorktreePane[]
}

export interface WorktreeBoard {
  rows: WorktreeRow[]
  errors: Array<{ projectId: string; projectName: string; message: string }>
  readAt: number
}

export interface WorktreeConflict {
  projectId: string
  paths: [string, string]
  files: string[]
}

export interface WorktreeConflicts {
  pairs: WorktreeConflict[]
  skipped: number
  oldGit: boolean
  failed: boolean
}

export type WorktreeFilter = 'all' | 'dirty' | 'merged' | 'idle'

export interface TreeStatus {
  branch: string
  upstream?: string
  ahead?: number
  behind?: number
  changes: number
}

export function parseTreeStatus(text: string): TreeStatus {
  const result: TreeStatus = { branch: '', changes: 0 }
  const parts = text.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i]
    if (!line) continue
    if (line.startsWith('# branch.head ')) result.branch = line.slice(14)
    else if (line.startsWith('# branch.upstream ')) result.upstream = line.slice(18)
    else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line)
      if (m) {
        result.ahead = Number(m[1])
        result.behind = Number(m[2])
      }
    } else if (/^[12u?] /.test(line)) {
      result.changes++
      if (line.startsWith('2 ')) i++
    }
  }
  if (result.branch === '(detached)') result.branch = ''
  return result
}

export function removalBlockers(row: WorktreeRow): string[] {
  const out: string[] = []
  if (row.main) out.push('To główny folder projektu: tego drzewa nie usuwa się z tego widoku.')
  if (row.locked) out.push('Drzewo jest zablokowane (git worktree lock).')
  if (row.missing) out.push('Folder drzewa nie istnieje.')
  if (row.changes === null) out.push('Nie udało się odczytać stanu drzewa.')
  else if (row.changes > 0) out.push(`W drzewie są niezapisane zmiany: ${row.changes}.`)
  if (!row.merged && !row.pushed)
    out.push(
      row.detached
        ? 'Odłączony HEAD nie jest scalony z gałęzią główną.'
        : 'Gałąź nie jest ani scalona z gałęzią główną, ani wypchnięta bez reszty.'
    )
  const terms = row.panes.filter((p) => p.kind !== 'chat')
  const chats = row.panes.filter((p) => p.kind === 'chat')
  if (terms.length) out.push(`W tym folderze pracuje panel: ${terms.map((p) => p.title).join(', ')}.`)
  if (chats.length) out.push(`W tym folderze pracuje czat: ${chats.map((p) => p.title).join(', ')}.`)
  return out
}

export const canRemove = (row: WorktreeRow): boolean => removalBlockers(row).length === 0

export function filterRows(rows: WorktreeRow[], filter: WorktreeFilter, query: string): WorktreeRow[] {
  const q = query.trim().toLowerCase()
  return rows.filter((r) => {
    if (filter === 'dirty' && !(r.changes === null || r.changes > 0)) return false
    if (filter === 'merged' && !(r.merged && !r.changes)) return false
    if (filter === 'idle' && r.panes.length) return false
    if (!q) return true
    return [r.path, r.branch, r.projectName, r.commit?.subject || '', ...r.panes.map((p) => p.title)].some((s) =>
      s.toLowerCase().includes(q)
    )
  })
}

const norm = (p: string): string => {
  const value = p.replace(/\\/g, '/')
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end -= 1
  const trimmed = value.slice(0, end)
  return /^[a-zA-Z]:(?:\/|$)|^\/\//.test(trimmed) ? trimmed.toLowerCase() : trimmed
}

export function treeOfFolder(trees: readonly string[], folder: string): string | undefined {
  const f = norm(folder)
  if (!f) return undefined
  let best: string | undefined
  let bestLength = -1
  for (const t of trees) {
    const n = norm(t)
    if (n && (f === n || f.startsWith(n + '/')) && n.length > bestLength) {
      best = t
      bestLength = n.length
    }
  }
  return best
}

export function withChats(rows: readonly WorktreeRow[], chats: readonly WorktreeChat[]): WorktreeRow[] {
  const open = chats.filter((c) => !c.archived && c.cwd)
  if (!open.length || !rows.length) return [...rows]
  const paths = rows.map((r) => r.path)
  const owner = new Map<string, WorktreePane[]>()
  for (const chat of open) {
    const tree = treeOfFolder(paths, chat.cwd)
    if (!tree) continue
    const pane: WorktreePane = { id: chat.id, title: chat.title || chat.agent, agent: chat.agent, kind: 'chat' }
    const list = owner.get(tree)
    if (list) list.push(pane)
    else owner.set(tree, [pane])
  }
  if (!owner.size) return [...rows]
  return rows.map((row) => {
    const extra = owner.get(row.path)
    if (!extra?.length) return row
    const seen = new Set(row.panes.map((p) => p.id))
    const added = extra.filter((p) => !seen.has(p.id))
    return added.length ? { ...row, panes: [...row.panes, ...added] } : row
  })
}
