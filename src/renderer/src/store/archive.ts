/*
 * Archiving and restoring agent sessions, and the Undo of a session action, for every place in the interface that
 * offers them.
 *
 * - The store holds whether the archive view is open and the archived terminal sessions; archived chats stay in the
 *   chat store with their mark (src/shared/session-archive.ts).
 * - archiveSession asks first when the agent still works, because archiving stops it. The pin, snooze, label and group
 *   move into the archive, so the lists, the groups and the label filter no longer see the session.
 * - restoreSession brings a session back where it was; openSession also shows it (showSession, for one not archived): a chat of the agent panel in the
 *   panel, with its project, anything else in the Agents view.
 * - offerUndo shows what happened with an Undo button for a few seconds, with the title of one session or the number of
 *   several. A session closed in the meantime is skipped, and so is one that was already restored.
 */
import { create } from 'zustand'
import {
  archiveMark,
  sessionAction,
  undoPark,
  type ArchivedTerminal,
  type SessionAction
} from '@shared/session-archive'
import type { SessionParkPatch, SessionParks } from '@shared/session-park'
import { api } from '../lib/api'
import { tr } from '../i18n/current'
import { attempt, useApp } from './app'
import { useChats } from './chats'

interface ArchiveState {
  open: boolean
  terminals: ArchivedTerminal[]
  load: () => Promise<void>
  show: () => void
  hide: () => void
}

export const useArchive = create<ArchiveState>((set) => ({
  open: false,
  terminals: [],
  load: async () => set({ terminals: await api.archiveList() }),
  show: () => {
    useApp.getState().set({ view: 'agents', inboxOpen: false, historyOpen: false })
    set({ open: true })
  },
  hide: () => set({ open: false })
}))

const DONE: Record<SessionAction, [one: string, many: string]> = {
  unpinned: ['Odpięto sesję: {0}.', 'Odpięto sesje: {0}.'],
  settled: ['Oznaczono sesję jako załatwioną: {0}.', 'Oznaczono sesje jako załatwione: {0}.'],
  snoozed: ['Odłożono sesję: {0}.', 'Odłożono sesje: {0}.']
}

const announce = (text: string, about: string, undo: () => Promise<void>): void => {
  const said = tr(text).replace('{0}', () => about)
  useApp.getState().toast('ok', said, { label: 'Cofnij', run: () => void attempt(undo) })
}

const titleOf = (id: string): string | undefined =>
  useChats.getState().chats.find((c) => c.id === id)?.title ??
  useApp.getState().terminals.find((t) => t.id === id)?.title

const exists = (id: string): boolean =>
  useApp.getState().terminals.some((t) => t.id === id) ||
  useChats.getState().chats.some((c) => c.id === id && !c.archived)

export async function applyPark(ids: readonly string[], patchOf: (id: string) => SessionParkPatch): Promise<void> {
  const all = await Promise.all(ids.map((id) => api.sessionPark(id, patchOf(id))))
  const parks = all.at(-1)
  if (parks) useApp.getState().set({ parks })
}

export function offerUndo(ids: readonly string[], patch: SessionParkPatch, before: SessionParks): void {
  const action = sessionAction(patch)
  if (!action || !ids.length) return
  const [one, many] = DONE[action]
  const title = ids.length === 1 ? titleOf(ids[0]) : undefined
  announce(title ? one : many, title || String(ids.length), () =>
    applyPark(ids.filter(exists), (id) => undoPark(before[id], patch))
  )
}

export async function archiveSession(id: string): Promise<void> {
  const chat = useChats.getState().chats.find((c) => c.id === id && !c.archived)
  const terminal = useApp.getState().terminals.find((t) => t.id === id)
  const title = titleOf(id)
  if (title === undefined || (!chat && !terminal)) return
  const working = chat ? chat.busy : terminal?.status === 'working' || terminal?.status === 'blocked'
  if (
    working &&
    !window.confirm(tr('{0} jeszcze pracuje. Zatrzymać i przenieść do archiwum?').replace('{0}', () => title))
  )
    return
  if (chat) {
    const park = useApp.getState().parks[id]
    useChats.getState().archive(id, archiveMark(Date.now(), park))
    if (park) await applyPark([id], () => undoPark(undefined, park))
  } else {
    useArchive.setState({ terminals: await api.archiveAdd(id) })
    await useApp.getState().refreshTerminals()
  }
  announce('Przeniesiono sesję do archiwum: {0}.', title, async () => {
    if (!exists(id)) await restoreSession(id)
  })
}

export async function restoreSession(id: string): Promise<void> {
  const chat = useChats.getState().chats.find((c) => c.id === id && c.archived)
  if (!chat) {
    await api.archiveRestore(id)
    await Promise.all([useArchive.getState().load(), useApp.getState().refreshTerminals()])
    return
  }
  const park = chat.archived?.park
  useChats.getState().patch(id, { archived: undefined })
  if (chat.dock) useChats.setState({ focusId: id })
  if (park) await applyPark([id], () => park)
}

export async function openSession(id: string): Promise<void> {
  await restoreSession(id)
  showSession(id)
}

export function showSession(id: string): void {
  const app = useApp.getState()
  const chat = useChats.getState().chats.find((c) => c.id === id)
  const project = app.projects.find((p) => p.id === chat?.projectId)
  if (chat?.dock && (project || !chat.projectId)) {
    if (project && app.projectId !== project.id) app.setProject(project.id)
    useChats.setState({ focusId: id })
    try {
      localStorage.setItem('skribly.dock.open', '1')
    } catch {}
    app.set({ dockOpen: true })
  } else {
    if (chat?.dock) useChats.getState().patch(id, { dock: false })
    app.set({ focusTerminal: id })
  }
  useArchive.getState().hide()
}

export async function removeArchived(id: string): Promise<void> {
  if (useChats.getState().chats.some((c) => c.id === id && c.archived)) return useChats.getState().close(id)
  useArchive.setState({ terminals: await api.archiveRemove(id) })
}
