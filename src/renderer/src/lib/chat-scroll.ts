/*
 * Keeps a chat thread at its end while messages arrive, by the rules of @shared/chat-scroll. The element passed in is
 * the marker at the end of the thread; its parent is the scrolling box.
 */
import { useEffect, useRef, type RefObject } from 'react'
import { followsAfterChange, followsAfterScroll, type ThreadState } from '@shared/chat-scroll'
import type { Chat } from '../store/chats'

export function useFollowEnd(end: RefObject<HTMLElement | null>, chat: Chat): void {
  const following = useRef(true)
  const seen = useRef<ThreadState>(undefined)

  useEffect(() => {
    const box = end.current?.parentElement
    if (!box) return
    let before = box.scrollTop
    const onScroll = () => {
      following.current = followsAfterScroll(following.current, before, box)
      before = box.scrollTop
    }
    box.addEventListener('scroll', onScroll, { passive: true })
    return () => box.removeEventListener('scroll', onScroll)
  }, [end])

  useEffect(() => {
    const next = {
      id: chat.id,
      sent: chat.messages.filter((m) => m.role === 'user').length,
      queued: chat.queue?.length ?? 0
    }
    following.current = followsAfterChange(following.current, seen.current, next)
    seen.current = next
    if (following.current) end.current?.scrollIntoView({ block: 'end' })
  }, [end, chat.id, chat.messages, chat.queue])
}
