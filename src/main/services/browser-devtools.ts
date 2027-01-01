/*
 * The developer tools of a page of the built-in browser, shown inside the window next to the page instead of in a window
 * of their own, which on macOS covers a full-screen app. The tools run in a WebContentsView that lies over an empty place
 * of the Browser view; the view says where that place is and when something covers it. A <webview> cannot hold them:
 * Electron 45 loads the tools there but never connects them to the page. The page has to be a guest of a window, and its
 * tools go with it when the tab closes or the window reloads.
 */
import { BrowserWindow, webContents, WebContentsView, type WebContents } from 'electron'
import type { ToolsPlace } from '@shared/types'

const open = new Map<number, WebContentsView>()

const guestOf = (id: number): WebContents | undefined => {
  const contents = Number.isInteger(id) ? webContents.fromId(id) : undefined
  return contents?.getType() === 'webview' ? contents : undefined
}

const pixels = (value: unknown, zoom: number): number => Math.max(0, Math.round((Number(value) || 0) * zoom))

export function browserDevToolsClose(pageId: number): void {
  const view = open.get(pageId)
  if (!view) return
  open.delete(pageId)
  const page = guestOf(pageId)
  if (page) page.closeDevTools()
  for (const window of BrowserWindow.getAllWindows()) window.contentView.removeChildView(view)
  if (!view.webContents.isDestroyed()) view.webContents.close()
}

export function browserDevTools(pageId: number, place: ToolsPlace | undefined): void {
  const page = guestOf(pageId)
  const host = page?.hostWebContents
  const window = host && BrowserWindow.fromWebContents(host)
  if (!page || !window) throw new Error('Tej strony już nie ma.')
  let view = open.get(pageId)
  if (!view) {
    if (!place) return
    view = new WebContentsView()
    open.set(pageId, view)
    view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.contentView.addChildView(view)
    page.setDevToolsWebContents(view.webContents)
    page.openDevTools()
    page.once('destroyed', () => browserDevToolsClose(pageId))
  }
  view.setVisible(Boolean(place))
  if (!place) return
  const zoom = host.getZoomFactor()
  view.setBounds({
    x: pixels(place.x, zoom),
    y: pixels(place.y, zoom),
    width: pixels(place.width, zoom),
    height: pixels(place.height, zoom)
  })
}
