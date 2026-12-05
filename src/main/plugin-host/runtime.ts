/*
 * Starts a plugin in its own hidden, sandboxed window (.docs/adr/0003-plugin-code-in-a-sandboxed-renderer.md). The
 * window is never shown and cannot take the focus; it has no Node, context isolation and Chromium's sandbox, and its
 * own in-memory session named after the plugin. In that session every request is cancelled except the plugin's own
 * `skribly-plugin://<name>/` scheme (served by serve.ts), every permission is refused, downloads are cancelled, and
 * the window can neither navigate nor open another one; devtools exist only in a development build. WebRTC, which
 * that request filter does not see, is shut three ways: the page script removes its APIs before plugin code runs
 * (src/plugin-host/lockdown.ts), the window sends no UDP that bypasses a proxy, and the session's proxy is a black
 * hole on the discard port of the loopback, so traffic that slipped past the filter goes nowhere; the plugin's own
 * scheme is served in the app and never touches the proxy. The scheme is registered without service workers. Its preload
 * passes the one MessagePort of a MessageChannelMain to the page, the other end is the connection of connection.ts
 * with the broker behind it, so the declared and granted permissions are the plugin's only way out. stop() asks the
 * plugin to deactivate and then destroys the window. The scheme is registered as privileged before the app is ready
 * (registerPluginScheme); the app's own session does not serve it. The session's handler asks the gate set by
 * setPluginGate (the service's dataOf) on every request and serves nothing for a plugin that is disabled, removed or
 * changed since it was enabled; until a gate is set it serves nothing at all. pluginSession and lockContents are the same
 * lockdown for the plugin's page view (page-view.ts): the session with its request filter, permission denials and
 * black-hole proxy, ready before anything loads, and a web contents with the WebRTC policy, no new window, no webview
 * and no navigation (the page view may move only between the plugin's own pages, in the main frame and in a subframe).
 */
import { app, BrowserWindow, MessageChannelMain, protocol, session, type Session, type WebContents } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FromHost, ToHost } from '@shared/plugin-host-protocol'
import { connectPlugin, type ConnectOptions, type PluginConnection } from './connection'
import { HOST_PAGE, isOwnPage, PLUGIN_SCHEME, pluginUrl, serveEnabled, type Served } from './serve'

export const BLACK_HOLE_PROXY = 'socks5://127.0.0.1:9'

const here = path.dirname(fileURLToPath(import.meta.url))
const hostScriptFile = path.join(here, '../preload/plugin-host.cjs')
const preloadFile = path.join(here, '../preload/plugin.cjs')

let hostScript: string | undefined
const readHostScript = (): string | undefined => {
  hostScript ??= fs.existsSync(hostScriptFile) ? fs.readFileSync(hostScriptFile, 'utf8') : undefined
  return hostScript
}

export function registerPluginScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: PLUGIN_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        allowServiceWorkers: false,
        stream: false
      }
    }
  ])
}

const toResponse = (served: Served): Response =>
  new Response(served.status === 200 ? new Uint8Array(Buffer.from(served.body)) : null, {
    status: served.status,
    headers: served.headers
  })

const locked = new WeakSet<Session>()
const proxied = new WeakMap<Session, Promise<void>>()
let gate: (name: string) => string[] | undefined = () => undefined

export function setPluginGate(dataOf: (name: string) => string[] | undefined): void {
  gate = dataOf
}

function lockSession(ses: Session, name: string, base: string): void {
  if (locked.has(ses)) return
  locked.add(ses)
  const own = `${PLUGIN_SCHEME}://${name}/`
  ses.protocol.handle(PLUGIN_SCHEME, (request) =>
    toResponse(serveEnabled(request.url, { name, base, dataOf: (asked) => gate(asked), hostScript: readHostScript }))
  )
  ses.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !details.url.startsWith(own) }))
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  ses.on('will-download', (event) => event.preventDefault())
}

export async function pluginSession(name: string, base: string): Promise<Session> {
  const ses = session.fromPartition(`plugin:${name}`, { cache: false })
  lockSession(ses, name, base)
  let proxy = proxied.get(ses)
  if (!proxy) {
    proxy = ses.setProxy({ proxyRules: BLACK_HOLE_PROXY })
    proxied.set(ses, proxy)
  }
  await proxy
  return ses
}

export function lockContents(contents: WebContents, name: string, ownPages: boolean): void {
  const guard = (event: { preventDefault: () => void }, url: string): void => {
    if (!ownPages || !isOwnPage(url, name)) event.preventDefault()
  }
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => guard(event, event.url))
  contents.on('will-frame-navigate', (event) => guard(event, event.url))
  contents.on('will-redirect', (event) => event.preventDefault())
  contents.on('will-attach-webview', (event) => event.preventDefault())
}

export interface RunningPlugin {
  connection: PluginConnection
  stop(): Promise<void>
}

export function startPluginWindow(
  base: string,
  options: Omit<ConnectOptions, 'main'> & { mainFile: string }
): RunningPlugin {
  const name = options.manifest.name
  const ses = session.fromPartition(`plugin:${name}`, { cache: false })
  const ready = pluginSession(name, base)
  const win = new BrowserWindow({
    show: false,
    focusable: false,
    skipTaskbar: true,
    paintWhenInitiallyHidden: false,
    webPreferences: {
      session: ses,
      preload: preloadFile,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      devTools: !app.isPackaged,
      backgroundThrottling: false
    }
  })
  lockContents(win.webContents, name, false)

  const { port1, port2 } = new MessageChannelMain()
  const listeners: Array<(message: FromHost) => void> = []
  port1.on('message', (event) => listeners.forEach((listener) => listener(event.data as FromHost)))
  port1.start()
  const queue: ToHost[] = []
  let open = false
  const post = (message: ToHost): void => {
    if (open) port1.postMessage(message)
    else queue.push(message)
  }
  win.webContents.once('did-finish-load', () => {
    win.webContents.postMessage('skribly-plugin:port', null, [port2])
    open = true
    for (const message of queue.splice(0)) port1.postMessage(message)
  })
  const connection = connectPlugin(
    { post, onMessage: (listener) => void listeners.push(listener) },
    { ...options, main: pluginUrl(name, options.mainFile) }
  )
  const close = (): void => {
    port1.close()
    if (!win.isDestroyed()) win.destroy()
  }
  win.webContents.once('render-process-gone', () => {
    void connection.stop()
    close()
  })
  void ready.then(() => win.loadURL(pluginUrl(name, HOST_PAGE))).catch(() => undefined)
  return {
    connection,
    stop: async () => {
      if (!win.isDestroyed()) await connection.stop()
      close()
    }
  }
}
