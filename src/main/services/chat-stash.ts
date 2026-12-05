/*
 * Stores half-written chat drafts (text and attachment paths) in the app data folder.
 * The list is capped; nothing is sent to a model until the user restores a draft and sends it.
 */
import { randomUUID } from 'node:crypto'
import { readJson, writeJson } from '../store'
import { addChatStash, parseChatStashes, removeChatStash, type ChatStash } from '@shared/chat-stash'

const FILE = 'chat-stash'

export function chatStashList(): ChatStash[] {
  return parseChatStashes(readJson<unknown>(FILE, []))
}

export function chatStashSave(input: { text: string; files?: string[]; chatId?: string }): ChatStash {
  const item: ChatStash = {
    id: randomUUID(),
    text: input.text,
    files: input.files || [],
    savedAt: new Date().toISOString(),
    ...(input.chatId ? { chatId: input.chatId } : {})
  }
  const next = addChatStash(chatStashList(), item)
  if (!next.some((s) => s.id === item.id)) throw new Error('Nie udało się schować pustego szkicu.')
  writeJson(FILE, next)
  return item
}

export function chatStashRemove(id: string): ChatStash[] {
  const next = removeChatStash(chatStashList(), id)
  writeJson(FILE, next)
  return next
}
