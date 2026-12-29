/*
 * The archive of terminal sessions, kept in session-archive.json in the app data folder.
 *
 * - Archiving writes the record first and closes the session after it, so a session is never lost between the two. Only
 *   a session that can come back is taken: a local one whose agent can resume it and whose own session id is known.
 * - Restoring starts the agent with its resume command in the same folder, under the same id, and puts the pin, snooze,
 *   label and group back. The record goes away only once the session runs, so a failed start leaves it in the archive.
 * - Removing a record deletes nothing else: the agent keeps its own history.
 * - withoutArchived drops the agent sessions of archived terminals and chats from a list, so the session history and
 *   the Recent work card leave them out.
 */
import type { SessionKind, TerminalInfo } from '@shared/types'
import { archiveMark, parseArchivedTerminals, parseArchiveMark, type ArchivedTerminal } from '@shared/session-archive'
import { readJson, writeJson } from '../store'
import { agentSpec, customAgent, isCustomKind } from './agents'
import { createTerminal, getTerminal, killTerminal, listTerminals } from './pty'
import { listParks, setPark } from './session-park'

const FILE = 'session-archive'

const stored = (): ArchivedTerminal[] => parseArchivedTerminals(readJson<unknown>(FILE, []))

export const archiveList = (): ArchivedTerminal[] => stored().filter((record) => !getTerminal(record.id))

const canResume = (kind: SessionKind): boolean =>
  kind !== 'shell' && Boolean(isCustomKind(kind) ? customAgent(kind)?.resumeArgs?.length : agentSpec(kind).resumeArgs)

const nameOf = (kind: SessionKind): string =>
  (isCustomKind(kind) ? customAgent(kind)?.name : kind === 'shell' ? undefined : agentSpec(kind).name) || kind

export function archiveAdd(id: string): ArchivedTerminal[] {
  const t = getTerminal(id)
  if (!t) throw new Error('Terminal został zamknięty.')
  const kind = t.agent || t.kind
  if (!t.agentSession || t.machine || t.hidden || !canResume(kind))
    throw new Error(
      'Tej sesji nie można zarchiwizować, bo nie da się jej później wznowić. Oznacz ją jako załatwioną albo zamknij panel.'
    )
  const record: ArchivedTerminal = {
    ...archiveMark(Date.now(), listParks()[id]),
    id,
    kind,
    cwd: t.cwd,
    title: t.title,
    agentSession: t.agentSession,
    agent: t.agent,
    projectId: t.projectId,
    taskKey: t.taskKey,
    name: t.name,
    worktree: t.worktree
  }
  writeJson(FILE, [...archiveList(), record])
  killTerminal(id)
  return archiveList()
}

const restoring = new Map<string, Promise<TerminalInfo>>()

async function restore(id: string): Promise<TerminalInfo> {
  const record = archiveList().find((r) => r.id === id)
  if (!record) throw new Error('Tej sesji nie ma już w archiwum.')
  if (!canResume(record.kind))
    throw new Error('Agent tej sesji nie ma już polecenia wznowienia. Sprawdź Ustawienia → Agenci.')
  const taken = listTerminals().some((t) => t.name === record.name)
  const info = await createTerminal(
    {
      id,
      kind: record.kind,
      cwd: record.cwd,
      projectId: record.projectId,
      taskKey: record.taskKey,
      title: record.title,
      name: taken ? undefined : record.name,
      worktree: record.worktree,
      resume: record.agentSession
    },
    { hint: `Skribly: wznawiam sesję ${nameOf(record.kind)} z archiwum (${record.agentSession.slice(0, 8)}…).` }
  )
  if (record.park) setPark(id, record.park)
  writeJson(FILE, archiveList())
  return info
}

export function archiveRestore(id: string): Promise<TerminalInfo> {
  const running = restoring.get(id)
  if (running) return running
  const started = restore(id).finally(() => restoring.delete(id))
  restoring.set(id, started)
  return started
}

export function archiveRemove(id: string): ArchivedTerminal[] {
  const rest = archiveList().filter((record) => record.id !== id)
  writeJson(FILE, rest)
  return rest
}

function archivedSessionIds(): Set<string> {
  const chats = readJson<unknown>('chats', [])
  const fromChats = (Array.isArray(chats) ? chats : []).flatMap((chat: { archived?: unknown; sessionId?: unknown }) =>
    parseArchiveMark(chat?.archived) && typeof chat.sessionId === 'string' ? [chat.sessionId] : []
  )
  return new Set([...archiveList().map((record) => record.agentSession), ...fromChats])
}

export function withoutArchived<T extends { id: string }>(sessions: T[]): T[] {
  const archived = archivedSessionIds()
  return archived.size ? sessions.filter((session) => !archived.has(session.id)) : sessions
}
