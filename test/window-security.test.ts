/*
 * Tests of the main window's security rules (src/main/window-security.ts): navigation away from the app is
 * refused, a file: navigation and an http: link never reach the system browser, https: links do, <webview> guests lose
 * their preload and Node, permissions are denied unless listed, and the Content-Security-Policy header and the meta
 * tag of the renderer carry the same strict policy.
 *
 * The web contents and the session are small fakes that record what the rules hand to Electron, so no window opens.
 */
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import type { Session, WebContents, WebPreferences } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import {
  CONTENT_SECURITY_POLICY,
  guestPopupDecision,
  hardenWebview,
  isAppUrl,
  navigationDecision,
  pageRequestBlocked,
  permissionAllowed,
  secureAppSession,
  secureMainWindow,
  secureSession,
  withContentSecurityPolicy
} from '../src/main/window-security'
import { registerNetworkSwitch } from '../src/main/services/network'
import { NETWORK_CALLS } from '../src/shared/privacy'

const FILE_APP = 'file:///Applications/Skribly%20Agent.app/Contents/Resources/app.asar/out/renderer/index.html'
const DEV_APP = 'http://localhost:5173/'

type OpenHandler = (details: { url: string }) => { action: string; overrideBrowserWindowOptions?: object }

class FakeContents extends EventEmitter {
  openHandler?: OpenHandler
  setWindowOpenHandler(handler: OpenHandler): void {
    this.openHandler = handler
  }
  navigate(event: string, url: string): boolean {
    const prevent = vi.fn<() => void>()
    this.emit(event, { url, preventDefault: prevent })
    return prevent.mock.calls.length > 0
  }
}

function mainWindow(appUrl = FILE_APP) {
  const contents = new FakeContents()
  const opened: string[] = []
  secureMainWindow(contents as unknown as WebContents, appUrl, (url) => opened.push(url))
  return { contents, opened }
}

function fakeSession() {
  const calls: { request?: Function; check?: Function; headers?: Function; before?: Function; filter?: object } = {}
  const ses = {
    setPermissionRequestHandler: (fn: Function) => (calls.request = fn),
    setPermissionCheckHandler: (fn: Function) => (calls.check = fn),
    webRequest: {
      onHeadersReceived: (fn: Function) => (calls.headers = fn),
      onBeforeRequest: (filter: object, fn: Function) => {
        calls.filter = filter
        calls.before = fn
      }
    }
  }
  return { ses: ses as unknown as Session, calls }
}

describe('navigation of the main window', () => {
  it('denies a file: navigation outside the app page and opens nothing', () => {
    const { contents, opened } = mainWindow()
    expect(contents.navigate('will-navigate', 'file:///etc/passwd')).toBe(true)
    expect(contents.navigate('will-redirect', 'file:///Users/you/.ssh/id_ed25519')).toBe(true)
    expect(opened).toEqual([])
  })

  it('keeps the app page itself, with or without a query or hash', () => {
    const { contents } = mainWindow()
    expect(contents.navigate('will-navigate', FILE_APP)).toBe(false)
    expect(contents.navigate('will-navigate', `${FILE_APP}#/code`)).toBe(false)
    const dev = mainWindow(DEV_APP)
    expect(dev.contents.navigate('will-navigate', 'http://localhost:5173/?view=code')).toBe(false)
    expect(dev.contents.navigate('will-navigate', 'http://localhost:5174/')).toBe(true)
  })

  it('sends an https: navigation to the system browser instead of the window', () => {
    const { contents, opened } = mainWindow()
    expect(contents.navigate('will-navigate', 'https://example.com/')).toBe(true)
    expect(opened).toEqual(['https://example.com/'])
  })

  it('denies other schemes outright', () => {
    for (const url of ['http://example.com/', 'smb://host/share', 'javascript:alert(1)', 'skribly://x', 'not a url'])
      expect(navigationDecision(url, FILE_APP)).toBe('deny')
  })
})

describe('links that open a window', () => {
  it('denies an http: external link and never hands it to the system browser', () => {
    const { contents, opened } = mainWindow()
    expect(contents.openHandler?.({ url: 'http://example.com/' })).toEqual({ action: 'deny' })
    expect(opened).toEqual([])
  })

  it('opens an https: link in the system browser and no window in the app', () => {
    const { contents, opened } = mainWindow()
    expect(contents.openHandler?.({ url: 'https://github.com/skribly/agent' })).toEqual({ action: 'deny' })
    expect(opened).toEqual(['https://github.com/skribly/agent'])
  })

  it('denies file: and custom schemes', () => {
    const { contents, opened } = mainWindow()
    contents.openHandler?.({ url: 'file:///etc/hosts' })
    contents.openHandler?.({ url: 'vscode://file/etc/hosts' })
    expect(opened).toEqual([])
  })
})

describe('the browser panel webview', () => {
  it('strips the preload, Node and insecure switches from an attached webview', () => {
    const prefs = {
      preload: '/tmp/evil.js',
      preloadURL: 'file:///tmp/evil.js',
      nodeIntegration: true,
      contextIsolation: false,
      sandbox: false,
      webSecurity: false,
      allowRunningInsecureContent: true,
      enableBlinkFeatures: 'X'
    } as unknown as WebPreferences
    expect(hardenWebview(prefs, { src: 'https://claude.ai' })).toBe(true)
    expect(prefs).toEqual({
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false
    })
  })

  it('refuses a webview that starts on file: and keeps one on a dev server', () => {
    const { contents } = mainWindow()
    const refuse = vi.fn<() => void>()
    contents.emit('will-attach-webview', { preventDefault: refuse }, {}, { src: 'file:///etc/passwd' })
    expect(refuse).toHaveBeenCalled()
    const keep = vi.fn<() => void>()
    contents.emit('will-attach-webview', { preventDefault: keep }, {}, { src: 'http://localhost:5173' })
    expect(keep).not.toHaveBeenCalled()
  })

  it('lets agent tabs open identity-provider sign-ins in the app and nothing else', () => {
    expect(guestPopupDecision('https://accounts.google.com/o/oauth2')).toBe('login')
    expect(guestPopupDecision('https://claude.ai/login')).toBe('login')
    expect(guestPopupDecision('https://example.com/')).toBe('external')
    expect(guestPopupDecision('http://accounts.google.com/')).toBe('deny')
    expect(guestPopupDecision('file:///etc/passwd')).toBe('deny')
  })

  it('secures the popups of a guest and of its sign-in windows', () => {
    const { contents, opened } = mainWindow()
    const guest = new FakeContents()
    contents.emit('did-attach-webview', {}, guest)
    expect(guest.openHandler?.({ url: 'http://example.com/' })).toEqual({ action: 'deny' })
    expect(guest.openHandler?.({ url: 'https://github.com/login' }).action).toBe('allow')
    const child = new FakeContents()
    guest.emit('did-create-window', { webContents: child })
    expect(child.openHandler?.({ url: 'https://example.com/' })).toEqual({ action: 'deny' })
    expect(opened).toEqual(['https://example.com/'])
  })
})

describe('permissions', () => {
  it('denies by default and allows only the listed ones', () => {
    expect(permissionAllowed('clipboard-sanitized-write', FILE_APP, FILE_APP)).toBe(true)
    expect(permissionAllowed('media', FILE_APP, FILE_APP)).toBe(false)
    expect(permissionAllowed('notifications', 'https://claude.ai/', FILE_APP)).toBe(false)
    expect(permissionAllowed('geolocation', 'https://example.com/', FILE_APP)).toBe(false)
    expect(permissionAllowed('openExternal', 'https://cursor.com/', FILE_APP)).toBe(false)
    expect(permissionAllowed('clipboard-sanitized-write', 'https://claude.ai/', FILE_APP)).toBe(true)
    expect(permissionAllowed('clipboard-sanitized-write', 'file:///tmp/x.html', FILE_APP)).toBe(false)
  })

  it('installs a request and a check handler on every session', () => {
    const { ses, calls } = fakeSession()
    secureSession(ses, FILE_APP)
    const answer = vi.fn<(allowed: boolean) => void>()
    calls.request?.({ getURL: () => 'https://example.com/' }, 'media', answer, {
      requestingUrl: 'https://example.com/'
    })
    expect(answer).toHaveBeenCalledWith(false)
    expect(calls.check?.({ getURL: () => FILE_APP }, 'clipboard-sanitized-write', 'file://')).toBe(true)
    expect(calls.headers).toBeUndefined()
  })
})

describe('Content-Security-Policy', () => {
  it('is strict: scripts only from the app, no eval, no inline script, no plugins', () => {
    const directives = Object.fromEntries(
      CONTENT_SECURITY_POLICY.split(';').map((d) => {
        const [name, ...values] = d.trim().split(/\s+/)
        return [name, values]
      })
    )
    expect(directives['script-src']).toEqual(["'self'"])
    expect(directives['default-src']).toEqual(["'self'"])
    expect(directives['object-src']).toEqual(["'none'"])
    expect(directives['base-uri']).toEqual(["'none'"])
    expect(directives['worker-src']).toEqual(["'self'"])
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/unsafe-eval|\*/)
  })

  it('sets the header on the dev server page and replaces a weaker one', () => {
    const headers = withContentSecurityPolicy('http://localhost:5173/index.html', DEV_APP, {
      'content-type': ['text/html'],
      'content-security-policy': ["default-src *; script-src 'unsafe-eval'"]
    })
    expect(headers).toEqual({ 'content-type': ['text/html'], 'Content-Security-Policy': [CONTENT_SECURITY_POLICY] })
    expect(withContentSecurityPolicy('https://example.com/', DEV_APP, { a: ['b'] })).toEqual({ a: ['b'] })
  })

  it('is installed on the app session as a response header for the dev server only', () => {
    const dev = fakeSession()
    secureAppSession(dev.ses, DEV_APP)
    const done = vi.fn<(response: object) => void>()
    dev.calls.headers?.({ url: DEV_APP, responseHeaders: {} }, done)
    expect(done).toHaveBeenCalledWith({ responseHeaders: { 'Content-Security-Policy': [CONTENT_SECURITY_POLICY] } })
    const built = fakeSession()
    secureAppSession(built.ses, FILE_APP)
    expect(built.calls.headers).toBeUndefined()
    expect(built.calls.request).toBeTypeOf('function')
  })

  it('is the same policy as the meta tag of the renderer page', () => {
    const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8')
    const meta = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)
    expect(meta?.[1]).toBe(CONTENT_SECURITY_POLICY)
  })
})

describe('the switch "no network calls by the app" on the app page', () => {
  it('cancels a request of the page to an address off this computer only while the switch is on', () => {
    expect(pageRequestBlocked('https://img.shields.io/badge.svg', true, true)).toBe(true)
    expect(pageRequestBlocked('http://tracker.example/avatar.png', true, true)).toBe(true)
    expect(pageRequestBlocked('wss://example.com/socket', true, true)).toBe(true)
    expect(pageRequestBlocked('https://img.shields.io/badge.svg', true, false)).toBe(false)
    expect(pageRequestBlocked('http://localhost:5173/src/main.tsx', true, true)).toBe(false)
    expect(pageRequestBlocked('ws://127.0.0.1:5173/', true, true)).toBe(false)
    expect(pageRequestBlocked('https://github.com/skribly/agent/releases/latest', false, true)).toBe(false)
  })

  it('is installed on the app session and reads the switch at each request', () => {
    let off = false
    const built = fakeSession()
    secureAppSession(built.ses, FILE_APP, () => off)
    expect(built.calls.filter).toEqual({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] })
    const image = { url: 'https://example.com/pixel.png', webContentsId: 1 }
    const answer = vi.fn<(response: { cancel: boolean }) => void>()
    built.calls.before?.(image, answer)
    off = true
    built.calls.before?.(image, answer)
    built.calls.before?.({ url: 'https://example.com/latest-mac.yml' }, answer)
    expect(answer.mock.calls.map(([r]) => r.cancel)).toEqual([false, true, false])
  })

  it('follows the app switch through the gate of its privacy entry when no reader is given', () => {
    const built = fakeSession()
    secureAppSession(built.ses, FILE_APP)
    const image = { url: 'https://example.com/pixel.png', webContentsId: 1 }
    const answer = vi.fn<(response: { cancel: boolean }) => void>()
    try {
      built.calls.before?.(image, answer)
      registerNetworkSwitch(() => true)
      built.calls.before?.(image, answer)
    } finally {
      registerNetworkSwitch(() => false)
    }
    expect(answer.mock.calls.map(([r]) => r.cancel)).toEqual([false, true])
    expect(NETWORK_CALLS.find((c) => c.id === 'page-images')?.files).toEqual(['src/main/window-security.ts'])
  })
})

describe('the main window and its preload', () => {
  it('is sandboxed with context isolation and no Node', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/main/index.ts'), 'utf8')
    const prefs = source.slice(
      source.indexOf('webPreferences: {'),
      source.indexOf('}', source.indexOf('webPreferences: {'))
    )
    expect(prefs).toMatch(/sandbox: true/)
    expect(prefs).toMatch(/contextIsolation: true/)
    expect(prefs).toMatch(/nodeIntegration: false/)
    expect(prefs).not.toMatch(/webSecurity: false|allowRunningInsecureContent|experimentalFeatures|enableBlinkFeatures/)
  })

  it('has a preload that needs only the modules a sandboxed preload may load', () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/preload/index.ts'), 'utf8')
    const imports = [...source.matchAll(/^import\s+(?:\{([^}]*)\}\s+from\s+)?'([^']+)'/gm)]
    expect(imports.map((m) => m[2])).toEqual(['electron'])
    const names = imports[0][1].split(',').map((n) => n.trim())
    const sandboxed = new Set(['contextBridge', 'crashReporter', 'ipcRenderer', 'nativeImage', 'webFrame', 'webUtils'])
    expect(names.every((n) => sandboxed.has(n))).toBe(true)
    expect(source).not.toMatch(/\brequire\(|process\.(env|versions|cwd)/)
  })

  it('answers IPC only for the app page', () => {
    expect(isAppUrl(FILE_APP, FILE_APP)).toBe(true)
    expect(isAppUrl('file:///tmp/other/index.html', FILE_APP)).toBe(false)
    expect(isAppUrl('https://claude.ai/', FILE_APP)).toBe(false)
    expect(isAppUrl('', FILE_APP)).toBe(false)
    const ipc = fs.readFileSync(path.join(__dirname, '../src/main/ipc.ts'), 'utf8')
    expect(ipc).toMatch(/isAppUrl\(event\.senderFrame\?\.url \?\? '', appUrl\)/)
  })
})
