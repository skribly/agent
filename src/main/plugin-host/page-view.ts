/*
 * Shows the view and settings pages of an enabled plugin (.docs/adr/0005-extension-runtime-and-review.md) in a
 * WebContentsView laid over the page area of the main window, never in a frame of the app's own page. The view is
 * created here, in the main process, with the plugin's locked session `plugin:<name>` of runtime.ts (every request but
 * the plugin's own files cancelled, every permission refused, the black-hole proxy set before anything loads), Chromium's
 * sandbox, context isolation, no Node, no preload and no webview, and its web contents get the same WebRTC policy and
 * refusals as the hidden plugin window: no new window, no redirect, and no navigation in the main frame or a subframe
 * except to another page of the same plugin. One page shows at a time. The renderer reports the rectangle of the page
 * area in CSS pixels (or nothing while a dialog covers it or it scrolled away) and the view follows it in window
 * pixels; it closes when the renderer asks, when the plugin is turned off, when the main window reloads or closes and
 * when its renderer goes away. Each show has a generation token: a close, another show or a plugin that is no longer
 * enabled while the session is being prepared or the page loads leaves no view behind.
 * Focus moves into the page only on the person's request, and Escape gives it back to the app.
 */
import { app, WebContentsView, type BrowserWindow } from 'electron'
import { pageBounds, pluginUrl, type PageRect } from './serve'
import { lockContents, pluginSession } from './runtime'

let host: () => BrowserWindow | undefined = () => undefined
let shown: { name: string; view: WebContentsView; owner: BrowserWindow } | undefined
let pending: { name: string; token: number } | undefined
let generation = 0
const watched = new WeakSet<BrowserWindow>()

const destroy = (owner: BrowserWindow, view: WebContentsView): void => {
  if (!owner.isDestroyed()) owner.contentView.removeChildView(view)
  if (!view.webContents.isDestroyed()) view.webContents.close()
}

export function setPluginPageHost(provider: () => BrowserWindow | undefined): void {
  host = provider
}

export function closePluginPage(name?: string): void {
  if (pending && (name === undefined || pending.name === name)) {
    pending = undefined
    generation += 1
  }
  const current = shown
  if (!current || (name !== undefined && current.name !== name)) return
  shown = undefined
  destroy(current.owner, current.view)
}

export function movePluginPage(rect: PageRect | null): void {
  const current = shown
  if (!current || current.owner.isDestroyed()) return
  const bounds = pageBounds(rect, current.owner.webContents.getZoomFactor())
  if (bounds) current.view.setBounds(bounds)
  current.view.setVisible(Boolean(bounds))
}

export function focusPluginPage(): void {
  if (shown && !shown.view.webContents.isDestroyed()) shown.view.webContents.focus()
}

export async function showPluginPage(options: {
  name: string
  file: string
  base: string
  rect: PageRect | null
  enabled: () => boolean
}): Promise<void> {
  closePluginPage()
  const owner = host()
  if (!owner || owner.isDestroyed())
    throw new Error('Okno aplikacji jest zamknięte, więc strony wtyczki nie ma gdzie pokazać.')
  generation += 1
  const token = generation
  pending = { name: options.name, token }
  const current = (): boolean => token === generation && !owner.isDestroyed() && options.enabled()
  const ses = await pluginSession(options.name, options.base)
  if (!current()) {
    if (pending?.token === token) pending = undefined
    return
  }
  pending = undefined
  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })
  lockContents(view.webContents, options.name, true)
  view.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'Escape' || owner.isDestroyed()) return
    event.preventDefault()
    owner.webContents.focus()
  })
  view.webContents.once('render-process-gone', () => closePluginPage(options.name))
  view.setBackgroundColor('#00000000')
  view.setVisible(false)
  owner.contentView.addChildView(view)
  shown = { name: options.name, view, owner }
  if (!watched.has(owner)) {
    watched.add(owner)
    owner.webContents.on('did-navigate', () => closePluginPage())
    owner.webContents.on('render-process-gone', () => closePluginPage())
    owner.once('closed', () => closePluginPage())
  }
  movePluginPage(options.rect)
  await view.webContents.loadURL(pluginUrl(options.name, options.file)).catch(() => undefined)
  if (shown?.view === view && !current()) closePluginPage(options.name)
}
