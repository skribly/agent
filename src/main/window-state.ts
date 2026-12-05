/*
 * Remembers the size, position and maximised state of the main window in window-state.json of the data folder.
 * The saved bounds are used at the next start only when they still fall on a connected display, so a window left on an
 * unplugged monitor opens on the primary one. No secret is stored here. The pure helpers take the displays as an
 * argument, so they are tested without Electron.
 */
import type { Rectangle } from 'electron'
import { readJson, writeJson } from './store'

export const MIN_WIDTH = 640
export const MIN_HEIGHT = 480
export const DEFAULT_SIZE = { width: 1480, height: 920 }

export interface WindowState extends Partial<Rectangle> {
  maximized?: boolean
}

export function usableBounds(state: WindowState, displays: readonly Rectangle[]): Partial<Rectangle> {
  const { x, y, width, height } = state
  if (typeof width !== 'number' || typeof height !== 'number') return DEFAULT_SIZE
  const size = { width: Math.max(MIN_WIDTH, Math.round(width)), height: Math.max(MIN_HEIGHT, Math.round(height)) }
  if (typeof x !== 'number' || typeof y !== 'number') return size
  const visible = displays.some(
    (d) => x + 80 < d.x + d.width && x + size.width - 80 > d.x && y >= d.y - 8 && y + 80 < d.y + d.height
  )
  return visible ? { x: Math.round(x), y: Math.round(y), ...size } : size
}

export const loadWindowState = (): WindowState => readJson<WindowState>('window-state.json', {})

export const saveWindowState = (state: WindowState): void => {
  writeJson('window-state.json', state)
}
