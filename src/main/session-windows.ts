/*
 * Agent sessions opened in a window of their own, at most one window per session.
 *
 * index.ts gives the function that creates a window; without it nothing opens, so tests use fake windows. A session
 * stays in the main process: its window only shows it, closing the window sends it back to the main one, and ending the
 * session closes its window. Every change is sent as the session:windows event, so the main window does not draw, and
 * so resize, a terminal that another window shows.
 */
import { emit } from './bus'

export interface SessionWindow {
  isDestroyed(): boolean
  isMinimized(): boolean
  isFocused(): boolean
  restore(): void
  show(): void
  focus(): void
  close(): void
  on(event: 'closed', listener: () => void): unknown
}

const windows = new Map<string, SessionWindow>()
let create: ((id: string) => SessionWindow) | undefined

export function setSessionWindowHost(host: (id: string) => SessionWindow): void {
  create = host
}

export const sessionWindows = (): string[] => [...windows.keys()]

export const sessionWindow = (id: string): SessionWindow | undefined => windows.get(id)

export function showSessionWindow(id: string): boolean {
  const win = windows.get(id)
  if (!win) return false
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  return true
}

export function openSessionWindow(id: string): void {
  if (showSessionWindow(id) || !create) return
  const win = create(id)
  windows.set(id, win)
  win.on('closed', () => {
    if (windows.get(id) === win) windows.delete(id)
    emit('session:windows', sessionWindows())
  })
  emit('session:windows', sessionWindows())
}

export function closeSessionWindow(id: string): void {
  const win = windows.get(id)
  if (win && !win.isDestroyed()) win.close()
}

export const closeSessionWindows = (): void => sessionWindows().forEach(closeSessionWindow)
