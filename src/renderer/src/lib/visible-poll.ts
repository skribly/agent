/*
 * Repeats a read while the page is visible and never while it is hidden: the app's budget is no polling while the
 * window or the view is hidden. The read runs at once when started (if the page is visible), then again a fixed time
 * after the previous read finished, so slow reads never pile up. Hiding the page (a minimised or hidden window)
 * cancels the next read; showing it reads at once and starts over. The returned function stops everything; the view
 * calls it when it closes. The document is a parameter so the timer can be tested without a browser.
 */

export interface VisibilitySource {
  readonly hidden: boolean
  addEventListener(type: 'visibilitychange', listener: () => void): void
  removeEventListener(type: 'visibilitychange', listener: () => void): void
}

export function visiblePoll(
  read: () => Promise<unknown> | unknown,
  everyMs: number,
  doc: VisibilitySource = document
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let generation = 0
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  const tick = async (gen: number) => {
    timer = undefined
    try {
      await read()
    } catch {}
    if (stopped || doc.hidden || gen !== generation) return
    timer = setTimeout(() => void tick(gen), everyMs)
  }
  const onVisibility = () => {
    clear()
    generation++
    if (!doc.hidden && !stopped) void tick(generation)
  }
  doc.addEventListener('visibilitychange', onVisibility)
  if (!doc.hidden) void tick(generation)
  return () => {
    stopped = true
    clear()
    doc.removeEventListener('visibilitychange', onVisibility)
  }
}
