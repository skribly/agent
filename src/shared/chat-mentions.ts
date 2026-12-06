/*
 * Mentions in the chat composer: typing `@` lists the other chat sessions and `#` lists the open pull requests, and a
 * pick becomes a chip on the draft. It is used by the chat composer and the chat store.
 *
 * On send, the chips become a short context block after the person's message: the end of a mentioned session and the
 * number, title and link of a mentioned pull request, so the agent can read them without the person pasting anything.
 * The message shown in the thread stays the person's own text with the chip names.
 */

export type Mention =
  { kind: 'session'; id: string; title: string } | { kind: 'pr'; number: number; title: string; url: string }

export interface MentionTurn {
  role: string
  text: string
}

export const MAX_MENTIONS = 6
export const MENTION_TURNS = 4
export const MENTION_TURN_CHARS = 800

export function mentionTrigger(text: string): '@' | '#' | undefined {
  const m = /(?:^|\s)([@#])$/.exec(text)
  return m?.[1] === '@' || m?.[1] === '#' ? m[1] : undefined
}

export function dropTrigger(text: string): string {
  return text.replace(/[@#]$/, '')
}

export function mentionKey(m: Mention): string {
  return m.kind === 'session' ? `s:${m.id}` : `pr:${m.number}`
}

export function addMention(list: Mention[], m: Mention): Mention[] {
  if (list.some((x) => mentionKey(x) === mentionKey(m)) || list.length >= MAX_MENTIONS) return list
  return [...list, m]
}

export function mentionLabel(m: Mention): string {
  return m.kind === 'session' ? `@${m.title}` : `#${m.number} ${m.title}`
}

const turns = (messages: MentionTurn[]): string =>
  messages
    .filter((t) => (t.role === 'user' || t.role === 'agent') && t.text.trim())
    .slice(-MENTION_TURNS)
    .map((t) => {
      const text = t.text.length > MENTION_TURN_CHARS ? `${t.text.slice(0, MENTION_TURN_CHARS)}…` : t.text
      return `${t.role === 'user' ? 'Człowiek' : 'Agent'}: ${text}`
    })
    .join('\n')

export function mentionContext(mentions: Mention[], sessions: Record<string, MentionTurn[]>): string {
  if (!mentions.length) return ''
  const parts = mentions.map((m) =>
    m.kind === 'session'
      ? `Sesja „${m.title}” (koniec rozmowy):\n${turns(sessions[m.id] || []) || '(pusta)'}`
      : `Pull request #${m.number} „${m.title}”: ${m.url} (szczegóły: gh pr view ${m.number})`
  )
  return `\n\nOdniesienia dołączone przez człowieka:\n\n${parts.join('\n\n')}`
}

export function shownWithMentions(text: string, mentions: Mention[]): string {
  if (!mentions.length) return text
  return `${text}\n${mentions.map(mentionLabel).join(' ')}`.trim()
}
