/*
 * The way back from a side chat (src/shared/side-chat.ts): a button on a finished answer puts it as a quote into the
 * message field of the main chat and shows that chat, in the agent panel or in its pane, with the caret after the quote.
 * Nothing is sent, so the person can cut the quote, add a comment or drop it. There is no button once the main chat is
 * closed or in the archive.
 */
import { MessageSquarePlus } from 'lucide-react'
import { sideResult } from '@shared/side-chat'
import { Button } from '@skribly/ui/actions'
import { tr } from '../i18n/current'
import { useApp } from '../store/app'
import { useChats, type Chat } from '../store/chats'

const mainOf = (chats: Chat[], sideId: string): Chat | undefined => {
  const of = chats.find((c) => c.id === sideId)?.side?.of
  return of === undefined ? undefined : chats.find((c) => c.id === of && !c.archived)
}

export function addToMain(sideId: string, answer: string): void {
  const main = mainOf(useChats.getState().chats, sideId)
  const chunk = sideResult(answer, tr('Z czatu pobocznego:'))
  if (!main || !chunk) return
  const { projectId, setProject, set } = useApp.getState()
  const composerInsert = { chatId: main.id, chunk, at: Date.now(), focus: true }
  if (!main.dock) {
    useChats.setState({ composerInsert })
    set({ view: 'agents', focusTerminal: main.id })
    return
  }
  if (main.projectId && main.projectId !== projectId) setProject(main.projectId)
  useChats.setState({ composerInsert, focusId: main.id })
}

export function AddToMain({ chatId, text }: { chatId: string; text: string }) {
  const open = useChats((s) => mainOf(s.chats, chatId) !== undefined)
  if (!open) return null
  return (
    <Button size="sm" variant="outline" onPress={() => addToMain(chatId, text)}>
      <MessageSquarePlus size={13} aria-hidden />
      Dodaj do głównej rozmowy
    </Button>
  )
}
