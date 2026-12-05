/*
 * A fresh agent context inside the same chat thread, as pure helpers shared by the renderer and the tests.
 *
 * startFresh appends one marker message to the thread: everything above it stays visible as the record, and the next
 * send starts a new native session of the agent. The marker is not added to an empty thread or twice in a row.
 * sinceFresh returns the messages after the last marker, so a hand-off to another agent or a rewound replay carries
 * only the current context, never the turns the person chose to leave behind.
 */

export const FRESH_TEXT = 'Nowy kontekst agenta. Wiadomości powyżej zostają tylko do wglądu.'

export interface FreshMessage {
  role: string
  text: string
  fresh?: boolean
}

export const isFresh = (message: FreshMessage | undefined): boolean => message?.fresh === true

export function startFresh<T extends FreshMessage>(messages: readonly T[], marker: T): T[] {
  if (!messages.length || isFresh(messages.at(-1))) return [...messages]
  return [...messages, marker]
}

export function sinceFresh<T extends FreshMessage>(messages: readonly T[]): T[] {
  const at = messages.findLastIndex((message) => isFresh(message))
  return at < 0 ? [...messages] : messages.slice(at + 1)
}
