/*
 * Pure rules for the working folder of a session: moving a chat to another folder or project, and repairing a session
 * whose folder is gone. Shared by the main process, the renderer and tests.
 *
 * The own session of an agent belongs to the folder it ran in, so a moved chat drops the session id and its next
 * message carries the earlier turns, the same way a rewound chat does. The commits recorded for a rewind belong to the
 * old repository and are dropped too, so a rewind never restores files of the new one from them. Codex and Copilot CLI
 * keep their sessions in one place for all folders, so a pane of those two resumes its session in the new folder.
 * moveTargets gives the projects a chat can move to: every active one but its own.
 */
import { activeProjects } from './project-archive'
import type { SessionKind } from './types'

export type FolderFix = { action: 'retry' } | { action: 'folder'; path: string } | { action: 'detach' }

export interface FolderTarget {
  cwd: string
  projectId?: string
  scratch: boolean
}

const norm = (folder: string): string => {
  const plain = folder.replace(/\\/g, '/').replace(/(?<=.)\/+$/, '')
  return /^[a-z]:/i.test(plain) ? plain.toLowerCase() : plain
}

export const sameFolder = (a: string, b: string): boolean => norm(a) === norm(b)

export function projectAt<P extends { path: string }>(folder: string, projects: readonly P[]): P | undefined {
  const at = norm(folder)
  return projects
    .filter((p) => at === norm(p.path) || at.startsWith(`${norm(p.path)}/`))
    .toSorted((a, b) => norm(b.path).length - norm(a.path).length)[0]
}

export const moveTargets = <P extends { id: string; archived?: boolean }>(
  projects: readonly P[],
  current: string | undefined
): P[] => activeProjects(projects).filter((p) => p.id !== current)

export function movedChat<M extends { head?: string }>(
  chat: { cwd: string; messages: readonly M[] },
  to: FolderTarget
): FolderTarget | (FolderTarget & { sessionId: undefined; forked: true; messages: Array<Omit<M, 'head'>> }) {
  const target = { cwd: to.cwd, projectId: to.projectId, scratch: to.scratch }
  if (sameFolder(chat.cwd, to.cwd)) return target
  const messages = chat.messages.map(({ head: _head, ...message }) => message)
  return { ...target, sessionId: undefined, forked: true, messages }
}

const ANY_FOLDER = new Set<SessionKind>(['codex', 'copilot'])

export const resumesAnywhere = (kind: SessionKind): boolean => ANY_FOLDER.has(kind)

export function parseFolderFix(value: unknown): FolderFix | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { action, path } = value as { action?: unknown; path?: unknown }
  if (action === 'retry' || action === 'detach') return { action }
  return action === 'folder' && typeof path === 'string' && path.trim() ? { action, path } : undefined
}
