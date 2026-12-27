/*
 * Back and forward between the views of the main window. The views a person left are kept in order, newest last, at
 * most MAX_VIEW_HISTORY. Opening another view adds the view being left and drops the forward list; going back moves the
 * current view to the forward list, and going forward moves it back. A move to the view already shown changes nothing.
 */

export const MAX_VIEW_HISTORY = 50

export interface ViewHistory<T extends string = string> {
  back: T[]
  forward: T[]
}

export function visitView<T extends string>(history: ViewHistory<T>, from: T, to: T): ViewHistory<T> {
  if (from === to) return history
  return { back: [...history.back, from].slice(-MAX_VIEW_HISTORY), forward: [] }
}

export function stepViewBack<T extends string>(
  history: ViewHistory<T>,
  current: T
): { history: ViewHistory<T>; view?: T } {
  const view = history.back[history.back.length - 1]
  if (view === undefined) return { history }
  return { history: { back: history.back.slice(0, -1), forward: [...history.forward, current] }, view }
}

export function stepViewForward<T extends string>(
  history: ViewHistory<T>,
  current: T
): { history: ViewHistory<T>; view?: T } {
  const view = history.forward[history.forward.length - 1]
  if (view === undefined) return { history }
  return {
    history: { back: [...history.back, current].slice(-MAX_VIEW_HISTORY), forward: history.forward.slice(0, -1) },
    view
  }
}
