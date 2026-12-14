/*
 * A side chat on a session: a short parallel chat for a question that should not mix into the main history.
 * It is used by the chat store, which opens the side chat in the agent panel, and by the chat composer.
 *
 * When the side chat opens, the last turns of the main thread are kept as a small read-only context. The first message
 * of the side chat (and every message of an agent that cannot resume a session) carries that context, so the agent
 * knows what the question is about; nothing from the side chat is ever written into the main thread.
 */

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
      const text = m.text.length > SIDE_TURN_CHARS ? `${m.text.slice(0, SIDE_TURN_CHARS)}…` : m.text
      return `${m.role === 'user' ? 'Człowiek' : 'Agent'}: ${text}`
    })
    .join('\n\n')
}

function clipUnits(text: string, max: number): string {
  const cut = text.slice(0, max)
  const last = cut.charCodeAt(cut.length - 1)
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut
}

export function sideTitle(title: string): string {
  return clipUnits(`Pobocznie · ${title}`, 80)
}

export function sideNote(title: string): string {
  return `Czat poboczny do „${title}”. Nic stąd nie trafia do głównej rozmowy.`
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
