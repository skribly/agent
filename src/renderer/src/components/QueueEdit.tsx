/*
 * Editing a message that waits in the queue of a chat. The pencil on a waiting message takes it out of the queue
 * (store/chats.ts) and useQueueEdit puts its text and files into the composer; the draft that was there is set aside and
 * comes back when the edit ends. Sending puts the message back in its place, or sends it at once when the answer has
 * ended meanwhile. The bar says so and its button puts the message back unchanged. A composer that is opened again
 * during an edit shows the message as it was in the queue.
 */
import { Pencil, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { IconButton } from '@skribly/ui/actions'
import type { Mention } from '@shared/chat-mentions'
import { useChats, type QueuedEdit } from '../store/chats'

export interface ComposerDraft {
  text: string
  files: string[]
  mentions: Mention[]
}

const EMPTY: ComposerDraft = { text: '', files: [], mentions: [] }

export function useQueueEdit(
  chatId: string,
  draft: ComposerDraft,
  put: (draft: ComposerDraft, editing: boolean) => void
): void {
  const edit = useChats((s) => s.queueEdits[chatId])
  const shown = useRef<QueuedEdit>(undefined)
  const aside = useRef<ComposerDraft>(EMPTY)
  const latest = useRef({ draft, put })
  useEffect(() => {
    latest.current = { draft, put }
  })
  useEffect(() => {
    const before = shown.current
    if (before === edit) return
    shown.current = edit
    if (!edit) return latest.current.put(aside.current, false)
    if (!before) aside.current = latest.current.draft
    latest.current.put({ text: edit.item.text, files: edit.item.files, mentions: [] }, true)
  }, [edit])
}

export function QueueEditBar({
  chatId,
  busy,
  onCancelled
}: {
  chatId: string
  busy: boolean
  onCancelled: () => void
}) {
  const editing = useChats((s) => chatId in s.queueEdits)
  const cancel = useChats((s) => s.cancelQueueEdit)
  if (!editing) return null
  return (
    <output className="toolbar-row" style={{ padding: '0 2px' }}>
      <Pencil size={13} aria-hidden />
      <span className="small muted grow">
        {busy
          ? 'Edytujesz wiadomość z kolejki. Po wysłaniu wróci na swoje miejsce.'
          : 'Edytujesz wiadomość z kolejki. Odpowiedź już się skończyła, więc wiadomość pójdzie od razu.'}
      </span>
      <IconButton label="Anuluj edycję" size="sm" onPress={() => (cancel(chatId), onCancelled())}>
        <X size={12} />
      </IconButton>
    </output>
  )
}
