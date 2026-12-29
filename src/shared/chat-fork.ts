/*
 * Pure helpers for forking a chat from a chosen message: a new session keeps
 * the earlier turns, including that message, and the original chat is unchanged.
 */
export interface ForkMessage {
  role: 'user' | 'agent' | 'tool' | 'error'
  text: string
  head?: string
}

export function forkMessages(messages: ForkMessage[], index: number): ForkMessage[] | undefined {
  if (index < 0 || index >= messages.length) return undefined
  const copy = messages.slice(0, index + 1).filter((m) => m.text.trim() || m.role === 'user')
  return copy.length ? copy : undefined
}

export function forkTitle(title: string): string {
  const trimmed = title.trimEnd()
  const suffix = '(rozwidlenie)'
  const start = trimmed.length - suffix.length
  let rest = title
  if (start > 0 && trimmed.slice(start).toLowerCase() === suffix) {
    const before = trimmed.slice(0, start).trimEnd()
    if (before.length < start) rest = before
  }
  const base = rest.trim() || title.trim()
  return base ? `${base} (rozwidlenie)` : 'Rozwidlenie'
}
