/*
 * The button that saves a chat as a Markdown file, in the header of a chat and beside a chat read in the archive. The
 * main process asks where to save the file and masks the keys in it (src/main/services/chat-export.ts). It waits until
 * an answer ends, so the file never holds half of one.
 */
import { FileDown } from 'lucide-react'
import { hasConversation } from '@shared/chat-export'
import { agentLabel } from '@shared/session-handoff'
import { IconButton } from '@skribly/ui/actions'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import type { Chat } from '../store/chats'

export function ChatExport({ chat }: { chat: Chat }) {
  const project = useApp((s) => s.projects.find((p) => p.id === chat.projectId)?.name)
  const save = () =>
    attempt(async () => {
      const { title, agent, messages } = chat
      const file = await api.chatExport({ title, agent: agentLabel(agent), project, messages })
      if (file) useApp.getState().toast('ok', 'Zapisano rozmowę jako Markdown.')
    })
  return (
    <IconButton
      label="Zapisz rozmowę jako Markdown"
      size="sm"
      isDisabled={chat.busy || !hasConversation(chat.messages)}
      onPress={() => void save()}
    >
      <FileDown size={14} />
    </IconButton>
  )
}
