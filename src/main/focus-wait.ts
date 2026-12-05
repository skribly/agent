/*
 * Waits for the person to come back to the app before it asks something in a native dialog. The app never takes the
 * focus for its own questions (history consent, the write confirm of the control API): a dialog opens on a window
 * that is focused now, or on the window that next gains the focus, so the app never jumps over what the person is
 * doing. Notifications and a dock bounce may say that a question waits; a click on one is the person's own choice.
 * No electron import, so it is tested with fake windows; appFocusSource adapts Electron's app and BrowserWindow.
 */
export interface FocusWindow {
  isDestroyed(): boolean
  isFocused(): boolean
}

export interface FocusSource<W extends FocusWindow> {
  focused(): W | undefined
  onFocus(listener: (win: W) => void): () => void
}

export function whenFocused<W extends FocusWindow>(
  source: FocusSource<W>,
  signal?: AbortSignal
): Promise<W | undefined> {
  if (signal?.aborted) return Promise.resolve(undefined)
  const now = source.focused()
  if (now && !now.isDestroyed()) return Promise.resolve(now)
  return new Promise((resolve) => {
    const subscription: { off?: () => void } = {}
    let settled = false
    const done = (win: W | undefined): void => {
      if (settled) return
      settled = true
      subscription.off?.()
      signal?.removeEventListener('abort', abort)
      resolve(win)
    }
    const abort = (): void => done(undefined)
    subscription.off = source.onFocus((win) => {
      if (win && !win.isDestroyed()) done(win)
    })
    if (settled) subscription.off()
    signal?.addEventListener('abort', abort, { once: true })
  })
}

interface FocusApp<W> {
  on(event: 'browser-window-focus', listener: (event: unknown, win: W) => void): unknown
  removeListener(event: 'browser-window-focus', listener: (event: unknown, win: W) => void): unknown
}

interface FocusWindows<W> {
  getFocusedWindow(): W | null
}

export function appFocusSource<W extends FocusWindow>(app: FocusApp<W>, windows: FocusWindows<W>): FocusSource<W> {
  return {
    focused: () => {
      const win = windows.getFocusedWindow()
      return win && !win.isDestroyed() && win.isFocused() ? win : undefined
    },
    onFocus: (listener) => {
      const handler = (_event: unknown, win: W): void => listener(win)
      app.on('browser-window-focus', handler)
      return () => void app.removeListener('browser-window-focus', handler)
    }
  }
}
