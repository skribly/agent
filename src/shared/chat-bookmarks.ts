/*
 * Bookmarks on the answers of a chat. The mark is part of the message, so it is saved with the chat, goes away with a
 * message that a rewind drops and stays on the messages that a fork keeps. The list names an answer by its first line.
 */
import { replyLabel } from './chat-reply'

export interface BookmarkMessage {
  role: string
  text: string
  bookmark?: boolean
}

export interface ChatBookmark {
  index: number
  label: string
}

const canBookmark = (m: BookmarkMessage | undefined): boolean => m?.role === 'agent' && m.text.trim() !== ''

export function toggleBookmark<T extends BookmarkMessage>(messages: T[], index: number): T[] {
  if (!canBookmark(messages[index])) return messages
  return messages.map((m, i) => (i === index ? { ...m, bookmark: !m.bookmark } : m))
}

export const chatBookmarks = (messages: readonly BookmarkMessage[]): ChatBookmark[] =>
  messages.flatMap((m, index) => (m.bookmark && canBookmark(m) ? [{ index, label: replyLabel(m.text) || '…' }] : []))
