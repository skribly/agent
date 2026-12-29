/*
 * Suggests the next message of a chat session, on request: the last turns go to a one-shot, read-only agent that
 * answers with a single message the person might send next. It is used by the chat composer and the main process.
 *
 * The suggestion is only shown in the composer; it is never sent by itself. Long turns are cut so the request stays
 * small, and the reply is trimmed to one plain line.
 */

export interface TurnText {
  role: string
  text: string
}

export const MAX_TURNS = 6
export const MAX_TURN_CHARS = 1500
export const MAX_SUGGESTION = 300

export function recentTurns(messages: TurnText[]): TurnText[] {
  return messages
    .filter((m) => (m.role === 'user' || m.role === 'agent') && m.text.trim())
    .slice(-MAX_TURNS)
    .map((m) => ({
      role: m.role,
      text: m.text.length > MAX_TURN_CHARS ? `${m.text.slice(0, MAX_TURN_CHARS)}…` : m.text
    }))
}

export function canSuggest(messages: TurnText[]): boolean {
  const turns = recentTurns(messages)
  return turns.some((m) => m.role === 'user') && turns.at(-1)?.role === 'agent'
}

export function nextPromptRequest(messages: TurnText[], goal?: string): string {
  const turns = recentTurns(messages)
    .map((m) => `${m.role === 'user' ? 'Człowiek' : 'Agent'}: ${m.text}`)
    .join('\n\n')
  return [
    'Poniżej koniec rozmowy człowieka z agentem kodującym. Zaproponuj jedną następną wiadomość, którą człowiek może wysłać agentowi.',
    'Nie zmieniaj plików i niczego nie uruchamiaj. Odpowiedz tylko treścią tej wiadomości, w jednej linii, w języku człowieka, bez cudzysłowów i bez wstępu.',
    goal ? `Cel sesji: ${goal}` : '',
    turns
  ]
    .filter(Boolean)
    .join('\n\n')
}

const EDGE_START = '"\'„“”`'
const EDGE_END = '"\'„“”`'

const withoutEdgeMarks = (value: string): string => {
  let start = 0
  while (start < value.length && EDGE_START.includes(value.charAt(start))) start += 1
  let end = value.length
  while (end > start && EDGE_END.includes(value.charAt(end - 1))) end -= 1
  return value.slice(start, end)
}

export function parseSuggestion(text: string): string {
  const line =
    text
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) || ''
  const clean = withoutEdgeMarks(
    line.replace(/^(?:propozycja|sugestia|suggestion|next message|następna wiadomość)\s*:\s*/i, '')
  ).trim()
  return clean.length > MAX_SUGGESTION ? `${clean.slice(0, MAX_SUGGESTION - 1)}…` : clean
}
