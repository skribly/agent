/*
 * Brings the main window forward from the tray, the tray menu and a second start of the app, each a step the person
 * took; a question the app asks on its own never does (focus-wait.ts). Electron destroys a window when it is closed,
 * and on macOS the app keeps running in the tray, so the reference the main process holds can point at a destroyed
 * window: such a window is replaced by a new one instead of being shown. No electron import, so it is tested with a fake window.
 * showsQuietly is the switch of the end-to-end checks (SKRIBLY_E2E_QUIET=1): the window then appears without taking
 * the focus and the app asks no question in a native dialog, so a test run never pulls the person's screen to itself.
 */
export interface ShowableWindow {
  isDestroyed(): boolean
  isMinimized(): boolean
  restore(): void
  show(): void
  focus(): void
}

export const showsQuietly = (env: Record<string, string | undefined> = process.env): boolean =>
  env.SKRIBLY_E2E_QUIET === '1'

export function showOrCreate<W extends ShowableWindow>(current: W | undefined, create: () => W): W {
  if (!current || current.isDestroyed()) return create()
  if (current.isMinimized()) current.restore()
  current.show()
  current.focus()
  return current
}
