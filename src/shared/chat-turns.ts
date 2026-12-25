/*
 * Where a jump to the previous or next message of the person lands in a chat thread. Positions are distances from the
 * top of the thread's content. A step down past the last message goes to the end of the thread.
 */
export const TURN_MARGIN = 10

export type TurnStep = 'prev' | 'next'

export function turnTarget(tops: number[], scrollTop: number, step: TurnStep): number | 'end' | undefined {
  const places = tops.map((top) => Math.max(0, top - TURN_MARGIN))
  if (step === 'prev') {
    const at = places.findLastIndex((place) => place < scrollTop - 2)
    return at < 0 ? undefined : at
  }
  const at = places.findIndex((place) => place > scrollTop + 2)
  return at < 0 ? (places.length ? 'end' : undefined) : at
}
