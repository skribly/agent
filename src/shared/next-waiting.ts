/*
 * Picks the next session that waits for the person, for "send and go to the next session that waits".
 *
 * A session waits when it is blocked on a decision or finished a turn, and it is not snoozed, settled or otherwise
 * parked. The list comes in urgency order; the session the message was sent from is skipped, and after the last one
 * the search starts again at the first.
 */

export interface WaitingCandidate {
  id: string
  status: string
}

const WAITING = new Set(['blocked', 'done'])

export function nextWaitingSession(
  list: WaitingCandidate[],
  away: (id: string) => boolean,
  current: string | undefined
): string | undefined {
  const waiting = list.filter((t) => WAITING.has(t.status) && !away(t.id)).map((t) => t.id)
  if (!waiting.length) return undefined
  const at = current === undefined ? -1 : waiting.indexOf(current)
  if (at < 0) return waiting[0]
  if (waiting.length === 1) return undefined
  return waiting[(at + 1) % waiting.length]
}
