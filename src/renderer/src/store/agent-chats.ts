/*
 * Opens a session from an agent's own files as a chat of the agent panel, for the panel's list (AgentChats.tsx) and the
 * session history window (SessionHistory.tsx).
 *
 * - The chat keeps the id of the session, so the next message goes on in the same session. Nothing is copied. A session
 *   that already has a chat here opens that chat, also from the archive, so one session never gets two; what was said in
 *   it elsewhere meanwhile is added at the end.
 * - The app switches to the project of the session. A session from a folder that is not a project of the app opens as a
 *   chat without a project, in that folder, and the panel shows it next to the chats of the open project.
 * - Earlier messages are read only while the setting historyTranscript is on. Without it the title is the agent and a
 *   short id, because a title is saved with the chat.
 * - Two programs that write one session at the same time can lose messages (Claude Code's own documentation says so), so
 *   a session that is open in Claude Code says it in the chat.
 */
import { chatLabel, newerMessages } from '@shared/agent-chats'
import { importNote, importTitle } from '@shared/history-import'
import type { ClaudeLiveStatus, HistorySession } from '@shared/types'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { attempt, useApp } from './app'
import { openSession, showSession } from './archive'
import { useChats, type ChatMessage } from './chats'

const LIVE_NOTE =
  'Ten czat jest teraz otwarty w Claude Code. Zamknij go tam, zanim napiszesz tutaj, bo przy dwóch oknach naraz część wiadomości może zginąć.'

const showDock = (): void => {
  try {
    localStorage.setItem('skribly.dock.open', '1')
  } catch {}
  useApp.getState().set({ dockOpen: true })
}

const messagesOf = (id: string): ChatMessage[] => useChats.getState().chats.find((c) => c.id === id)?.messages ?? []

const append = (id: string, messages: ChatMessage[]): void => {
  if (messages.length) useChats.getState().patch(id, { messages: [...messagesOf(id), ...messages] })
}

export async function openAgentChat(s: HistorySession, agentName: string, live?: ClaudeLiveStatus): Promise<string> {
  const reads = useApp.getState().settings?.historyTranscript === true
  const warning: ChatMessage[] = live ? [{ role: 'tool', text: tr(LIVE_NOTE) }] : []
  await useChats.getState().load()
  const known = useChats.getState().chats.find((c) => c.agent === s.agent && c.sessionId === s.id)
  if (known) {
    if (known.archived) await openSession(known.id)
    else showSession(known.id)
    if (known.busy) return known.id
    if (reads) {
      const transcript = await api.historyTranscript(s.agent, s.id)
      append(known.id, newerMessages(messagesOf(known.id), transcript))
    }
    if (messagesOf(known.id).at(-1)?.text !== tr(LIVE_NOTE)) append(known.id, warning)
    return known.id
  }
  const project = useApp.getState().projects.find((p) => p.path === s.project)
  const id = useChats.getState().open({
    agent: s.agent,
    cwd: s.cwd,
    projectId: project?.id,
    title: (reads && chatLabel(s)) || importTitle(agentName, s.id),
    titled: reads && Boolean(chatLabel(s)),
    sessionId: s.id,
    allowEdits: false,
    dock: true
  })
  useChats.getState().patch(id, { messages: [{ role: 'tool', text: tr(importNote(s)) }, ...warning] })
  if (project && useApp.getState().projectId !== project.id) useApp.getState().setProject(project.id)
  useChats.setState({ focusId: id })
  showDock()
  useApp.getState().toast('ok', tr('Otwarto sesję w czacie. Następna wiadomość ją kontynuuje.'))
  if (reads)
    await attempt(async () => {
      const earlier = await api.historyTranscript(s.agent, s.id)
      if (!earlier.length) return
      const later = messagesOf(id).slice(1)
      useChats
        .getState()
        .patch(id, { messages: [{ role: 'tool', text: tr(importNote(s, earlier.length)) }, ...earlier, ...later] })
    })
  return id
}
