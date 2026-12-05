/*
 * Pure helpers for the chat composer stash: a short list of half-written prompts
 * and their attachments, capped so the file in the app data folder stays small.
 */
export const CHAT_STASH_MAX = 100

export interface ChatStash {
  id: string
  text: string
  files: string[]
  chatId?: string
  savedAt: string
}

export function parseChatStash(raw: unknown): ChatStash | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const rec = raw as Record<string, unknown>
  if (typeof rec.id !== 'string' || !rec.id) return undefined
  const text = typeof rec.text === 'string' ? rec.text : ''
  const files = Array.isArray(rec.files) ? rec.files.filter((f): f is string => typeof f === 'string' && !!f) : []
  if (!text.trim() && !files.length) return undefined
  const savedAt = typeof rec.savedAt === 'string' && rec.savedAt ? rec.savedAt : new Date(0).toISOString()
  const chatId = typeof rec.chatId === 'string' && rec.chatId ? rec.chatId : undefined
  return { id: rec.id, text, files, savedAt, ...(chatId ? { chatId } : {}) }
}

export function parseChatStashes(raw: unknown): ChatStash[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: ChatStash[] = []
  for (const item of raw) {
    const stash = parseChatStash(item)
    if (!stash || seen.has(stash.id)) continue
    seen.add(stash.id)
    out.push(stash)
    if (out.length >= CHAT_STASH_MAX) break
  }
  return out
}

export function addChatStash(list: ChatStash[], item: ChatStash): ChatStash[] {
  const parsed = parseChatStash(item)
  if (!parsed) return parseChatStashes(list)
  return parseChatStashes([parsed, ...list.filter((s) => s.id !== parsed.id)])
}

export function removeChatStash(list: ChatStash[], id: string): ChatStash[] {
  return parseChatStashes(list).filter((s) => s.id !== id)
}

export function latestChatStash(list: ChatStash[], chatId?: string): ChatStash | undefined {
  const stashes = parseChatStashes(list)
  if (chatId) {
    const same = stashes.find((s) => s.chatId === chatId)
    if (same) return same
  }
  return stashes[0]
}
