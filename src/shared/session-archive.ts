/*
 * Pure rules for archived sessions and for taking back a session action, shared by the main process, the renderer and
 * tests.
 *
 * An archived session leaves the lists and the search and takes no messages until it is restored. A chat carries the
 * mark itself (`archived`, in chats.json). A terminal session is a running program, so archiving closes it and keeps a
 * record with everything needed to resume it: its agent, the agent's own session id, the folder and the title. Both
 * keep the pin, snooze, label, note and group of the session, so restoring puts them back. Stored marks and records
 * that are not well formed are dropped, and an unknown field is ignored.
 *
 * undoPark gives the change that takes a pin, snooze or settle back to what the session had before, and sessionAction
 * names the change a person can take back.
 */
import { sanitizeParks, type SessionPark, type SessionParkPatch } from './session-park'
import type { AgentId, SessionKind } from './types'

export interface ArchiveMark {
  at: number
  park?: SessionPark
}

export interface ArchivedTerminal extends ArchiveMark {
  id: string
  kind: SessionKind
  cwd: string
  title: string
  agentSession: string
  agent?: AgentId
  projectId?: string
  taskKey?: string
  name?: string
  worktree?: string
}

export interface ArchiveRow {
  id: string
  type: 'chat' | 'terminal'
  title: string
  agent: SessionKind
  cwd: string
  projectId?: string
  note?: string
  at: number
}

export type SessionAction = 'unpinned' | 'settled' | 'snoozed'

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

const validTime = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && !Number.isNaN(new Date(value).getTime())

export const archiveMark = (at: number, park: SessionPark | undefined): ArchiveMark => (park ? { at, park } : { at })

export function parseArchiveMark(value: unknown): ArchiveMark | undefined {
  const raw = record(value)
  if (!raw || !validTime(raw.at)) return undefined
  return archiveMark(raw.at, sanitizeParks({ it: raw.park }).it)
}

export function parseArchivedTerminals(value: unknown): ArchivedTerminal[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: ArchivedTerminal[] = []
  for (const item of value) {
    const raw = record(item)
    const mark = parseArchiveMark(raw)
    const id = text(raw?.id)
    const kind = text(raw?.kind)
    const cwd = text(raw?.cwd)
    const agentSession = text(raw?.agentSession)
    if (!raw || !mark || !id || !kind || kind === 'shell' || !cwd || !agentSession || seen.has(id)) continue
    seen.add(id)
    const optional = { projectId: raw.projectId, taskKey: raw.taskKey, name: raw.name, worktree: raw.worktree }
    out.push({
      ...mark,
      id,
      kind: kind as SessionKind,
      cwd,
      title: text(raw.title) ?? id,
      agentSession,
      ...(text(raw.agent) ? { agent: raw.agent as AgentId } : {}),
      ...Object.fromEntries(Object.entries(optional).filter(([, v]) => text(v)))
    })
  }
  return out
}

interface ArchivedChat {
  id: string
  title: string
  agent: AgentId
  cwd: string
  projectId?: string
  archived?: ArchiveMark
}

export function archiveRows(
  chats: readonly ArchivedChat[],
  terminals: readonly ArchivedTerminal[],
  query: string,
  projectName: (id: string | undefined) => string | undefined
): ArchiveRow[] {
  const rows: ArchiveRow[] = [
    ...chats.flatMap((c) =>
      c.archived
        ? [
            {
              id: c.id,
              type: 'chat' as const,
              title: c.title,
              agent: c.agent,
              cwd: c.cwd,
              projectId: c.projectId,
              note: c.archived.park?.note,
              at: c.archived.at
            }
          ]
        : []
    ),
    ...terminals.map((t) => ({
      id: t.id,
      type: 'terminal' as const,
      title: t.name ? `@${t.name}` : t.title,
      agent: t.agent ?? t.kind,
      cwd: t.cwd,
      projectId: t.projectId,
      note: t.park?.note,
      at: t.at
    }))
  ]
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return rows
    .filter((row) => {
      const hay = [row.title, row.agent, row.cwd, projectName(row.projectId) ?? '', row.note ?? '']
        .join('\n')
        .toLowerCase()
      return words.every((word) => hay.includes(word))
    })
    .toSorted((a, b) => b.at - a.at || a.title.localeCompare(b.title))
}

export function sessionAction(patch: SessionParkPatch): SessionAction | undefined {
  if (patch.pinned === false) return 'unpinned'
  if (patch.settledAt) return 'settled'
  if (patch.snoozeUntil) return 'snoozed'
  return undefined
}

export function undoPark(before: SessionPark | undefined, patch: SessionParkPatch): SessionParkPatch {
  const undo: SessionParkPatch = {}
  if (patch.pinned !== undefined) undo.pinned = before?.pinned === true
  if (patch.snoozeUntil !== undefined) undo.snoozeUntil = before?.snoozeUntil ?? null
  if (patch.settledAt !== undefined) undo.settledAt = before?.settledAt ?? null
  if (patch.group !== undefined) undo.group = before?.group ?? null
  if (patch.label !== undefined) undo.label = before?.label ?? null
  if (patch.note !== undefined) undo.note = before?.note ?? null
  if (patch.order !== undefined) undo.order = before?.order ?? null
  return undo
}
