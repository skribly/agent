/*
 * The window security rules of the Electron security checklist (.docs/reference/electron-checklist.md) in one place.
 *
 * The main window may only show the app's own page: the dev server origin in development, the bundled index.html
 * in a build. A navigation elsewhere is refused, and a link the page tries to open becomes the system browser only
 * when it is https:. The browser panel's <webview> guests get no preload, no Node, a sandbox and web security on,
 * and may only start on http:, https: or about:blank. Agent tabs may open the sign-in popups of the identity
 * providers in the app, every other https: popup goes to the system browser. Every session denies a permission
 * request unless the app's own page asks to write the clipboard or go full screen, or a browser tab asks for the
 * same two. The Content-Security-Policy is the same string as the meta tag of src/renderer/index.html (a test keeps
 * them equal); it is also sent as a header for the dev server, because file: pages carry no headers. IPC is
 * answered only for a frame that shows the app's own page. While the switch "no network calls by the app" is on, the
 * app session cancels every request a page of it starts to an address off this computer (a remote image in a task's
 * Markdown, a README badge in the editor preview, an avatar), through the gate of the privacy sheet's entry
 * page-images; each such page request off this computer, sent or cancelled, is written to the privacy ledger under
 * page-images (loopback, such as the dev server, is not); requests of the main process itself are gated by
 * network.ts, and the browser panel, the plugins and the web audits run in sessions of their own.
 */
import type { Session, WebContents, WebPreferences } from 'electron'
import { isLoopback, networkBlocked, noteCall } from './services/network'

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://translate.googleapis.com https://api.mymemory.translated.net",
  "frame-src 'self' blob: https: http:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

const LOGIN_HOSTS =
  /(^|\.)(accounts\.google\.com|appleid\.apple\.com|login\.microsoftonline\.com|auth\.openai\.com|auth0\.openai\.com|claude\.ai|anthropic\.com|chatgpt\.com|cursor\.com|github\.com)$/

const APP_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen'])
const GUEST_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen'])

const parse = (url: string): URL | undefined => {
  try {
    return new URL(url)
  } catch {
    return undefined
  }
}

export function isAppUrl(url: string, appUrl: string): boolean {
  const target = parse(url)
  const app = parse(appUrl)
  if (!target || !app) return false
  if (app.protocol === 'file:') return target.protocol === 'file:' && target.pathname === app.pathname
  return target.origin === app.origin
}

export const isHttpsUrl = (url: string): boolean => parse(url)?.protocol === 'https:'

export type Navigation = 'allow' | 'external' | 'deny'

export function navigationDecision(url: string, appUrl: string): Navigation {
  if (isAppUrl(url, appUrl)) return 'allow'
  return isHttpsUrl(url) ? 'external' : 'deny'
}

export const windowOpenDecision = (url: string): Exclude<Navigation, 'allow'> => (isHttpsUrl(url) ? 'external' : 'deny')

export function guestPopupDecision(url: string): 'login' | 'external' | 'deny' {
  const target = parse(url)
  if (!target || target.protocol !== 'https:') return 'deny'
  return LOGIN_HOSTS.test(target.hostname) ? 'login' : 'external'
}

export function isGuestSourceAllowed(src: string | undefined): boolean {
  if (!src || src === 'about:blank') return true
  const protocol = parse(src)?.protocol
  return protocol === 'https:' || protocol === 'http:'
}

export function hardenWebview(webPreferences: WebPreferences, params: Record<string, string>): boolean {
  const prefs = webPreferences as Record<string, unknown>
  delete prefs.preload
  delete prefs.preloadURL
  webPreferences.nodeIntegration = false
  webPreferences.nodeIntegrationInSubFrames = false
  webPreferences.contextIsolation = true
  webPreferences.sandbox = true
  webPreferences.webSecurity = true
  webPreferences.allowRunningInsecureContent = false
  webPreferences.experimentalFeatures = false
  delete prefs.enableBlinkFeatures
  return isGuestSourceAllowed(params.src)
}

export function permissionAllowed(permission: string, requestingUrl: string, appUrl: string): boolean {
  if (isAppUrl(requestingUrl, appUrl)) return APP_PERMISSIONS.has(permission)
  const protocol = parse(requestingUrl)?.protocol
  return (protocol === 'https:' || protocol === 'http:') && GUEST_PERMISSIONS.has(permission)
}

export function withContentSecurityPolicy(
  url: string,
  appUrl: string,
  headers: Record<string, string | string[]> = {}
): Record<string, string | string[]> {
  if (!isAppUrl(url, appUrl)) return headers
  const rest = Object.fromEntries(
    Object.entries(headers).filter(([k]) => k.toLowerCase() !== 'content-security-policy')
  )
  return { ...rest, 'Content-Security-Policy': [CONTENT_SECURITY_POLICY] }
}

export function pageRequestBlocked(url: string, fromPage: boolean, networkOff: boolean): boolean {
  if (!networkOff || !fromPage) return false
  const protocol = parse(url)?.protocol
  if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'ws:' && protocol !== 'wss:') return false
  return !isLoopback(url)
}

const NETWORK_URLS = ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']

type Opener = (url: string) => unknown

export function secureSession(ses: Session, appUrl: string): void {
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(permissionAllowed(permission, details.requestingUrl || contents?.getURL() || '', appUrl))
  })
  ses.setPermissionCheckHandler((contents, permission, requestingOrigin) =>
    permissionAllowed(permission, contents?.getURL() || requestingOrigin, appUrl)
  )
}

export function secureAppSession(
  ses: Session,
  appUrl: string,
  networkOff: () => boolean = () => networkBlocked('page-images')
): void {
  secureSession(ses, appUrl)
  ses.webRequest.onBeforeRequest({ urls: NETWORK_URLS }, (details, callback) => {
    const cancel = pageRequestBlocked(details.url, details.webContentsId !== undefined, networkOff())
    if (!isLoopback(details.url)) noteCall('page-images', details.url, cancel)
    callback({ cancel })
  })
  if (!/^https?:/.test(appUrl)) return
  ses.webRequest.onHeadersReceived((details, callback) =>
    callback({ responseHeaders: withContentSecurityPolicy(details.url, appUrl, details.responseHeaders) })
  )
}

export function secureGuest(contents: WebContents, openExternal: Opener): void {
  contents.setWindowOpenHandler(({ url }) => {
    const decision = guestPopupDecision(url)
    if (decision === 'login')
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true } }
    if (decision === 'external') void openExternal(url)
    return { action: 'deny' }
  })
  contents.on('did-create-window', (child) => secureGuest(child.webContents, openExternal))
}

export function secureMainWindow(contents: WebContents, appUrl: string, openExternal: Opener): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (windowOpenDecision(url) === 'external') void openExternal(url)
    return { action: 'deny' }
  })
  const guard = (event: { preventDefault: () => void }, url: string) => {
    const decision = navigationDecision(url, appUrl)
    if (decision === 'allow') return
    event.preventDefault()
    if (decision === 'external') void openExternal(url)
  }
  contents.on('will-navigate', (event) => guard(event, event.url))
  contents.on('will-redirect', (event) => guard(event, event.url))
  contents.on('will-attach-webview', (event, webPreferences, params) => {
    if (!hardenWebview(webPreferences, params)) event.preventDefault()
  })
  contents.on('did-attach-webview', (_event, guest) => secureGuest(guest, openExternal))
}
