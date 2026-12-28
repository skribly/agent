/*
 * A side chat on a session: a short parallel chat for a question that should not mix into the main history.
 * It is used by the chat store, which opens the side chat in the agent panel, and by the chat composer.
 *
 * When the side chat opens, the last turns of the main thread are kept as a small read-only context. The first message
 * of the side chat (and every message of an agent that cannot resume a session) carries that context, so the agent
 * knows what the question is about. Nothing from the side chat goes into the main thread by itself: the person can put
 * one of its answers, as a quote, into the message field of the main thread (SideResult.tsx) or mention the side chat
 * there with `@`. isSideNote also knows the note of side chats saved before that was possible.
 */

import { quoteBlock } from './chat-quote'
import { clipUnits } from './clip'

export interface SideTurn {
  role: string
  text: string
}

export interface SideOf {
  of: string
  title: string
  context: string
}

export const SIDE_TURNS = 6
export const SIDE_TURN_CHARS = 1200

export function sideContext(messages: SideTurn[]): string {
  return messages
    .filter((m) => (m.role === 'user' || m.role === 'agent') && m.text.trim())
    .slice(-SIDE_TURNS)
    .map((m) => {
      const text = m.text.length > SIDE_TURN_CHARS ? `${clipUnits(m.text, SIDE_TURN_CHARS)}…` : m.text
      return `${m.role === 'user' ? 'Człowiek' : 'Agent'}: ${text}`
    })
    .join('\n\n')
}

export function sideTitle(title: string): string {
  return clipUnits(`Pobocznie · ${title}`, 80)
}

export function sideNote(title: string): string {
  return `Czat poboczny do „${title}”. Nic stąd nie trafia samo do głównej rozmowy.`
}

const earlierNote = (title: string): string => `Czat poboczny do „${title}”. Nic stąd nie trafia do głównej rozmowy.`

export const isSideNote = (text: string, title: string): boolean =>
  text === sideNote(title) || text === earlierNote(title)

export function sideResult(answer: string, lead: string): string {
  const quoted = quoteBlock(answer)
  return quoted ? `${lead}\n${quoted}` : ''
}

export function sidePrompt(side: SideOf, question: string): string {
  if (!side.context) return question
  return [
    'To pytanie poboczne do innej rozmowy. Odpowiedz krótko; nie zmieniaj plików, chyba że człowiek wyraźnie o to prosi.',
    `Koniec głównej rozmowy („${side.title}”):\n${side.context}`,
    `Pytanie:\n${question}`
  ].join('\n\n')
}

export function parseSide(raw: unknown): SideOf | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  return typeof o.of === 'string' && typeof o.title === 'string' && typeof o.context === 'string'
    ? { of: o.of, title: o.title, context: o.context.slice(0, SIDE_TURNS * (SIDE_TURN_CHARS + 20)) }
    : undefined
}
