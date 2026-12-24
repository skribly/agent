/*
 * When a chat thread follows its end. It follows while the person is at the end, and always after they sent or queued a
 * message or switched to another chat. Once they scroll up to read, a streaming answer leaves the view where it is
 * until they come back to the end. With the setting for it, a chat opens with the person's last message at the top, so a
 * long answer is read from its start; a thread filled with earlier turns counts as opened too. Pure, so the rules are tested without a window.
 */
export interface ScrollBox {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

export interface ThreadState {
  id: string
  sent: number
  queued: number
}

export const NEAR_END = 48
export const OPEN_MARGIN = 10

export const nearEnd = (box: ScrollBox): boolean => box.scrollHeight - box.clientHeight - box.scrollTop <= NEAR_END

export const followsAfterScroll = (following: boolean, before: number, box: ScrollBox): boolean =>
  nearEnd(box) || (following && box.scrollTop >= before)

export const followsAfterChange = (following: boolean, prev: ThreadState | undefined, next: ThreadState): boolean =>
  following || prev?.id !== next.id || next.sent > prev.sent || next.queued > prev.queued

export const opensThread = (prev: ThreadState | undefined, next: ThreadState): boolean =>
  next.sent > 0 && (prev?.id !== next.id || (prev.sent === 0 && next.sent > 1))
