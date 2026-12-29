/*
 * Measures the light-app budgets of `.docs/reference/budgets.md`, and only when the app is started with --measure
 * (scripts/measure.mjs starts it that way five times). Without the flag this module does nothing at all.
 * With it, the app runs on the data folder named by SKRIBLY_DATA_DIR (so it never shares the person's profile or
 * single-instance lock), and the module records: the first contentful paint of the main window as a wall-clock time,
 * the memory of all app processes (app.getAppMetrics) a fixed time after the start, and, while the window is hidden,
 * the timer callbacks that fire in the main process and the renderer, the network requests of every session and of
 * Node, and the requests the control API receives. It then writes one JSON object to SKRIBLY_MEASURE_OUT (or stdout)
 * and quits. The main-process timers and IPC handlers are wrapped as the second import of index.ts, before any other
 * module schedules a timer or registers a handler, so every request the renderer makes to the app while hidden is
 * counted. The renderer's own timers are counted from the moment the window is hidden (a timer that re-arms itself is
 * caught on its next round; an interval set up earlier is seen only through what it asks of the app); the counters
 * are added with executeJavaScript, so the page's Content-Security-Policy is not loosened.
 */
import { app, type BrowserWindow, ipcMain, session, type Session } from 'electron'
import diagnostics from 'node:diagnostics_channel'
import fs from 'node:fs'
import { performance } from 'node:perf_hooks'

export const MEASURE_FLAG = '--measure'
export const measuring = process.argv.includes(MEASURE_FLAG)

const seconds = (name: string, fallback: number): number => {
  const n = Number(process.env[name])
  return Number.isFinite(n) && n > 0 ? n : fallback
}

const SETTLE_S = seconds('SKRIBLY_MEASURE_SETTLE', 30)
const HIDDEN_S = seconds('SKRIBLY_MEASURE_HIDDEN', 60)
const PAINT_LIMIT_MS = 30_000

const realSetTimeout = globalThis.setTimeout
const wait = (ms: number) => new Promise<void>((resolve) => realSetTimeout(resolve, ms))

let counting = false
const timerSites = new Map<string, number>()
const requestHosts = new Map<string, number>()
const ipcCalls = new Map<string, number>()
let mainTimers = 0
let networkCalls = 0
let controlRequests = 0

const note = (what: string) => process.stderr.write(`measure: ${what} at ${Math.round(performance.now())} ms\n`)

const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1)

const shortenAppFile = (frame: string): string => {
  let from = 0
  while (from < frame.length) {
    const file = frame.indexOf('file://', from)
    if (file < 0) return frame
    const close = frame.indexOf(')', file + 7)
    const limit = close < 0 ? frame.length : close
    for (let at = limit - 1; at >= file + 7; at -= 1) {
      if (frame[at] !== '/') continue
      const kind = frame.startsWith('/out/', at) ? 'out' : frame.startsWith('/app.asar/', at) ? 'app.asar' : undefined
      if (kind !== undefined) {
        const start = file > 0 && frame[file - 1] === '(' ? file - 1 : file
        return `${frame.slice(0, start)}(${kind}/${frame.slice(at + kind.length + 2)}`
      }
    }
    if (close < 0) return frame
    from = close + 1
  }
  return frame
}

function callerSite(): string {
  const frame = new Error('site').stack?.split('\n')[3]?.trim() ?? '?'
  return shortenAppFile(frame.replace(/^at /, '')).slice(0, 160)
}

function wrapTimer(kind: 'setTimeout' | 'setInterval'): void {
  const globals = globalThis as unknown as Record<string, unknown>
  const real = globals[kind] as (...args: unknown[]) => unknown
  const wrapped = function (this: unknown, callback: unknown, ...rest: unknown[]) {
    if (typeof callback !== 'function') return Reflect.apply(real, this, [callback, ...rest])
    const site = `${kind} ${callbackName(callback)} ${callerSite()}`
    const invoke = function (this: unknown, ...args: unknown[]) {
      if (counting) {
        mainTimers++
        bump(timerSites, site)
      }
      return Reflect.apply(callback, this, args)
    }
    return Reflect.apply(real, this, [invoke, ...rest])
  }
  for (const key of Object.getOwnPropertySymbols(real))
    Object.defineProperty(wrapped, key, Object.getOwnPropertyDescriptor(real, key) ?? {})
  globals[kind] = wrapped
}

const callbackName = (callback: unknown): string => (callback as { name?: string }).name || 'anonymous'

const local = (url: string): boolean => /^(file|devtools|chrome|chrome-extension|data|blob):/i.test(url)

function countRequest(url: string): void {
  if (!counting || local(url)) return
  networkCalls++
  try {
    bump(requestHosts, new URL(url).host || url.slice(0, 40))
  } catch {
    bump(requestHosts, url.slice(0, 40))
  }
}

function watchSession(ses: Session): void {
  ses.webRequest.onSendHeaders((details) => countRequest(details.url))
}

function watchNode(): void {
  diagnostics.subscribe('http.client.request.start', (message) => {
    const request = (message as { request?: { protocol?: string; host?: string; path?: string } }).request
    countRequest(`${request?.protocol ?? 'http:'}//${request?.host ?? '?'}${request?.path ?? ''}`)
  })
  diagnostics.subscribe('undici:request:create', (message) => {
    const request = (message as { request?: { origin?: string; path?: string } }).request
    countRequest(`${request?.origin ?? 'http://?'}${request?.path ?? ''}`)
  })
  diagnostics.subscribe('http.server.request.start', () => {
    if (counting) controlRequests++
  })
}

const RENDERER_COUNTERS = `(() => {
  if (window.__skriblyMeasure) return
  const m = { on: false, timers: 0, frames: 0, sites: {} }
  Object.defineProperty(window, '__skriblyMeasure', { value: m })
  const site = () => (new Error().stack || '').split('\\n').slice(3, 4).join('').trim().replace(/^at /, '')
  for (const kind of ['setTimeout', 'setInterval']) {
    const real = window[kind]
    window[kind] = function (callback, ...rest) {
      if (typeof callback !== 'function') return real.call(this, callback, ...rest)
      const key = m.on ? kind + ' ' + site() : ''
      return real.call(this, function (...args) {
        if (m.on) {
          m.timers++
          const at = key || kind + ' (set before hiding)'
          m.sites[at] = (m.sites[at] || 0) + 1
        }
        return callback.apply(this, args)
      }, ...rest)
    }
  }
  const raf = window.requestAnimationFrame
  window.requestAnimationFrame = function (callback) {
    return raf.call(this, (time) => { if (m.on) m.frames++; callback(time) })
  }
})()`

const stages: Record<string, number> = {}
const stage = (name: string) => {
  stages[name] ??= Math.round(performance.timeOrigin + performance.now())
}

function watchWindow(win: BrowserWindow): void {
  win.once('show', () => stage('windowShownAt'))
  win.once('ready-to-show', () => stage('readyToShowAt'))
  win.webContents.once('did-finish-load', () => stage('pageLoadedAt'))
}

function watchIpc(): void {
  const handle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, listener) =>
    handle(channel, (event, ...args: unknown[]) => {
      if (counting) bump(ipcCalls, typeof args[0] === 'string' ? args[0] : channel)
      return listener(event, ...args)
    })
}

type Paint = { at: number; sinceNavigation: number }

const PAINT_ENTRY = `(() => { const e = performance.getEntriesByName('first-contentful-paint')[0]; return e ? { at: performance.timeOrigin + e.startTime, sinceNavigation: e.startTime } : null })()`

async function firstPaint(win: BrowserWindow, deadline: number): Promise<Paint | undefined> {
  if (win.isDestroyed() || Date.now() > deadline) return undefined
  const entry = (await win.webContents.executeJavaScript(PAINT_ENTRY).catch(() => null)) as Paint | null
  return entry ?? wait(50).then(() => firstPaint(win, deadline))
}

const renderer = (win: BrowserWindow, code: string) =>
  win.isDestroyed() ? Promise.resolve(undefined) : win.webContents.executeJavaScript(code).catch(() => undefined)

function memoryMB(): { totalMB: number; processes: Array<{ type: string; mb: number }> } {
  const metrics = app.getAppMetrics()
  const totalKB = metrics.reduce((sum, m) => sum + m.memory.workingSetSize, 0)
  return {
    totalMB: Math.round(totalKB / 102.4) / 10,
    processes: metrics.map((m) => ({ type: m.type, mb: Math.round(m.memory.workingSetSize / 1024) }))
  }
}

const top = (map: Map<string, number>) =>
  [...map.entries()]
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([key, count]) => ({ key, count }))

const nextWindow = () =>
  new Promise<BrowserWindow>((resolve) =>
    app.once('browser-window-created', (_event, win) => {
      watchWindow(win)
      resolve(win)
    })
  )

async function run(): Promise<void> {
  const created = nextWindow()
  app.on('session-created', watchSession)
  await app.whenReady()
  note('ready')
  watchSession(session.defaultSession)
  const readyAt = performance.timeOrigin + performance.now()
  const win = await created
  note('window created')
  const paint = await firstPaint(win, Date.now() + PAINT_LIMIT_MS)
  note(paint ? 'first paint seen' : 'no first paint')
  await wait(Math.max(0, performance.timeOrigin + SETTLE_S * 1000 - Date.now()))
  const memory = memoryMB()
  note('memory read')
  const { listTerminals } = await import('./pty')
  const panes = listTerminals().length
  if (!win.isDestroyed()) win.hide()
  await wait(1000)
  await renderer(win, RENDERER_COUNTERS)
  await renderer(win, 'window.__skriblyMeasure && (window.__skriblyMeasure.on = true)')
  counting = true
  await wait(HIDDEN_S * 1000)
  counting = false
  note('hidden phase over')
  const counted = (await renderer(
    win,
    'window.__skriblyMeasure ? { timers: window.__skriblyMeasure.timers, frames: window.__skriblyMeasure.frames, sites: window.__skriblyMeasure.sites } : null'
  )) as { timers: number; frames: number; sites: Record<string, number> } | null | undefined
  const repeating = [...timerSites.entries()].filter(([key, count]) => count > 1 || key.startsWith('setInterval'))
  const result = {
    version: app.getVersion(),
    electron: process.versions.electron,
    platform: process.platform,
    arch: process.arch,
    mainStartedAt: performance.timeOrigin,
    readyAt,
    ...stages,
    firstPaintAt: paint?.at ?? null,
    firstPaintSinceNavigationMs: paint ? Math.round(paint.sinceNavigation) : null,
    settleSeconds: SETTLE_S,
    panes,
    memory,
    hiddenSeconds: HIDDEN_S,
    hidden: {
      mainTimers,
      rendererTimers: counted?.timers ?? null,
      rendererFrames: counted?.frames ?? null,
      rendererTimerSites: top(new Map(Object.entries(counted?.sites ?? {}))),
      ipcCalls: [...ipcCalls.values()].reduce((sum, n) => sum + n, 0),
      ipcMethods: top(ipcCalls),
      repeatingMainTimers: repeating.reduce((sum, [, count]) => sum + count, 0),
      networkCalls,
      controlRequests,
      timerSites: top(timerSites),
      hosts: top(requestHosts)
    }
  }
  const text = JSON.stringify(result)
  const out = process.env.SKRIBLY_MEASURE_OUT
  if (out) fs.writeFileSync(out, text)
  else process.stdout.write(`${text}\n`)
  app.quit()
}

if (measuring) {
  const dir = process.env.SKRIBLY_DATA_DIR
  if (dir) app.setPath('userData', dir)
  wrapTimer('setTimeout')
  wrapTimer('setInterval')
  watchNode()
  watchIpc()
  void run().catch((error: unknown) => {
    process.stderr.write(`measure failed: ${(error as Error).message}\n`)
    app.exit(2)
  })
}
