/*
 * Changing where a session works: moving a chat to another project and the repair of a session whose folder is gone,
 * for every place in the interface that offers them.
 *
 * A moved chat keeps its messages; the rules are in src/shared/session-folder.ts. A chat of the agent panel stays there
 * and the app switches to its new project; a chat or a terminal in the panes goes to the workspace of its new folder
 * and is shown there, without the place it had by hand in the old list. Nothing moves while the agent answers. A folder
 * that belongs to a project of the app takes the session to that project, any other folder leaves the project as it is.
 * A pane is started again by the main process.
 */
import { movedChat, projectAt, sameFolder, type FolderFix, type FolderTarget } from '@shared/session-folder'
import type { TerminalInfo } from '@shared/types'
import { api } from '../lib/api'
import { tr } from '../i18n/current'
import { attempt, useApp } from './app'
import { useChats, type Chat } from './chats'
import { useLayout } from './layout'

export const isMissing = async (folder: string): Promise<boolean> => (await api.foldersMissing([folder])).length > 0

function idleChat(id: string): Chat {
  const chat = useChats.getState().chats.find((c) => c.id === id)
  if (!chat) throw new Error('Tej rozmowy już nie ma.')
  if (chat.busy) throw new Error('Poczekaj, aż agent skończy odpowiedź.')
  return chat
}

export function followPane(id: string): void {
  if (!useLayout.getState().locate(id)) return
  useLayout.getState().remove(id)
  const { parks, set } = useApp.getState()
  if (parks[id]?.order && !parks[id].group)
    void attempt(async () => set({ parks: await api.sessionPark(id, { order: null }) }))
  set({ focusTerminal: id })
}

function relocate(id: string, to: FolderTarget): void {
  const chat = idleChat(id)
  const app = useApp.getState()
  useChats.getState().patch(id, movedChat(chat, to))
  if (chat.dock) {
    if (to.projectId) app.setProject(to.projectId)
    useChats.setState({ focusId: id })
  } else if (!sameFolder(chat.cwd, to.cwd)) followPane(id)
}

export async function moveChat(id: string, projectId: string): Promise<void> {
  idleChat(id)
  const project = useApp.getState().projects.find((p) => p.id === projectId)
  if (!project) throw new Error('Nie znaleziono projektu.')
  if (await isMissing(project.path)) throw new Error(`Nie ma takiego folderu: ${project.path}`)
  relocate(id, { cwd: project.path, projectId, scratch: false })
  useApp.getState().toast(
    'ok',
    tr('Przeniesiono czat do projektu {0}.').replace('{0}', () => project.name)
  )
}

const pickFix = async (): Promise<FolderFix | undefined> => {
  const path = await api.pickFolder('Folder, w którym sesja ma działać dalej')
  return path ? { action: 'folder', path } : undefined
}

export async function repairChat(id: string, action: FolderFix['action']): Promise<boolean> {
  const chat = idleChat(id)
  if (action === 'retry') {
    if (await isMissing(chat.cwd)) throw new Error(`Folderu nadal nie ma: ${chat.cwd}`)
    return true
  }
  if (action === 'detach') {
    relocate(id, { cwd: await api.scratchDir(), scratch: true })
    return true
  }
  const fix = await pickFix()
  if (fix?.action !== 'folder') return false
  const project = projectAt(fix.path, useApp.getState().projects)
  relocate(id, { cwd: fix.path, projectId: project?.id ?? chat.projectId, scratch: !project && chat.scratch === true })
  return true
}

export async function repairTerminal(t: TerminalInfo, action: FolderFix['action']): Promise<boolean> {
  const fix = action === 'folder' ? await pickFix() : { action }
  if (!fix) return false
  const working = t.agent && (t.status === 'working' || t.status === 'blocked')
  if (working && !window.confirm(tr(`${t.title} jeszcze pracuje. Zakończyć sesję?`))) return false
  try {
    const { cwd } = await api.termRepairFolder(t.id, fix)
    if (!sameFolder(t.cwd, cwd)) followPane(t.id)
  } finally {
    await useApp.getState().refreshTerminals()
  }
  return true
}
