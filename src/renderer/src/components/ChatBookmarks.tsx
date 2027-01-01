/*
 * The list of bookmarked answers in the header of a chat. It shows only when the chat has a bookmark; picking one moves
 * the thread, and only the thread, to that answer. An answer is bookmarked with the button under it (AgentChat.tsx).
 */
import { Bookmark } from 'lucide-react'
import { useMemo } from 'react'
import { chatBookmarks } from '@shared/chat-bookmarks'
import { TURN_MARGIN } from '@shared/chat-turns'
import { scrollMotion } from '../lib/accessibility'
import type { Chat } from '../store/chats'
import { Popover } from './AgentToolbar'

const goTo = (chatId: string, index: number): void => {
  const box = document.querySelector(`.chat[data-chat="${CSS.escape(chatId)}"]`)
  const answer = box?.querySelector(`[data-message="${index}"]`)
  if (!box || !answer) return
  const top = answer.getBoundingClientRect().top - box.getBoundingClientRect().top - TURN_MARGIN
  box.scrollBy({ top, behavior: scrollMotion() })
}

export function ChatBookmarks({ chat }: { chat: Chat }) {
  const list = useMemo(() => chatBookmarks(chat.messages), [chat.messages])
  if (!list.length) return null
  return (
    <Popover
      label="Zakładki w rozmowie"
      shown={String(list.length)}
      width={300}
      button={
        <>
          <Bookmark size={14} /> <span className="num">{list.length}</span>
        </>
      }
    >
      {(close) => (
        <div className="tb-commands">
          {list.map((b) => (
            <div key={b.index} className="tb-item">
              <button type="button" className="tb-row" onClick={() => (close(), goTo(chat.id, b.index))}>
                <span className="grow ellipsis" translate="no">
                  {b.label}
                </span>
              </button>
            </div>
          ))}
        </div>
      )}
    </Popover>
  )
}
