/*
 * Implements the main process event bus for broadcasting application events to renderer windows.
 * It sends typed events to every open BrowserWindow and supports the renderer state flow.
 *
 * A window that is still loading receives the state with its first request.
 */
import { BrowserWindow } from 'electron'
import type { EventName, Events } from '@shared/types'

export function emit<K extends EventName>(name: K, payload: Events[K]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('skribly:event', name, payload)
  }
}
