/*
 * Pure helpers for rewinding a chat to a chosen message: the later turns are dropped, that prompt returns to the
 * composer, and a worktree restore is allowed only when a checkpoint exists and no other chat uses the same tree.
 * userTurns answers userTurnIndex for every message in one pass, so a long chat does not scan back from each
 * message on every render.
 */
import type { ChatGoal } from './chat-goal'

export interface RewindMessage {
  role: 'user' | 'agent' | 'tool' | 'error'
  text: string
  head?: string
}

export function userTurnIndex(messages: RewindMessage[], index: number): number | undefined {
  if (index < 0 || index >= messages.length) return undefined
  if (messages[index].role === 'user') return index
  for (let i = index - 1; i >= 0; i--) if (messages[i].role === 'user') return i
  return undefined
}

export function userTurns(messages: RewindMessage[]): Array<number | undefined> {
  let at: number | undefined
  return messages.map((m, i) => (m.role === 'user' ? (at = i) : at))
}

export function promptFromMessage(text: string): string {
  const parts = text.split(/\n\n📎 /)
  return (parts[0] || text).trim()
}

export function rewindChat(
  messages: RewindMessage[],
  index: number
): { messages: RewindMessage[]; prompt: string; head?: string } | undefined {
  const at = userTurnIndex(messages, index)
  if (at === undefined) return undefined
  const prompt = promptFromMessage(messages[at].text)
  if (!prompt) return undefined
  return { messages: messages.slice(0, at), prompt, ...(messages[at].head ? { head: messages[at].head } : {}) }
}

export function otherChatUsesTree(chats: Array<{ id: string; cwd: string }>, chatId: string, cwd: string): boolean {
  const tree = cwd.trim()
  if (!tree) return false
  return chats.some((c) => c.id !== chatId && c.cwd === tree)
}

export function historyPreamble(messages: RewindMessage[]): string {
  const turns = messages.filter((m) => m.role === 'user' || m.role === 'agent').filter((m) => m.text.trim())
  if (!turns.length) return ''
  const body = turns.map((m) => `${m.role === 'user' ? 'User' : 'Agent'}: ${m.text.trim()}`).join('\n\n')
  return `Earlier conversation (rewound; continue from here):\n\n${body}\n\n`
}

export function withRewindHistory(prompt: string, messages: RewindMessage[], rewound?: boolean): string {
  if (!rewound) return prompt
  const prefix = historyPreamble(messages)
  return prefix ? `${prefix}${prompt}` : prompt
}

export function parseHead(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const sha = raw.trim()
  return /^[0-9a-f]{7,40}$/i.test(sha) ? sha : undefined
}

export type { ChatGoal }
