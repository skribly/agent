/*
 * The plugin runtime of the extension API in the built app (.docs/adr/0003-plugin-code-in-a-sandboxed-renderer.md,
 * .docs/adr/0005-extension-runtime-and-review.md). The data folder is seeded with one sample plugin of each
 * contribution kind and two probe plugins; nothing runs until the plugin is enabled, then each handler kind answers
 * from its hidden sandboxed window, the view and settings pages load in the plugin's own locked page view over the
 * main window (its session is the plugin's partition, never a frame of the app's page) and the language file reaches
 * the plugin. A probe page in that view can neither fetch a foreign host nor load an image from one, open a window,
 * gather any WebRTC candidate, load a foreign subframe nor navigate away. Disabling a plugin closes its open page and
 * its session then answers 404, and a plugin disabled while its page view is being created ends with no view. The
 * probe's code finds no Node, no `require`, no way to the network outside the broker (fetch, a foreign WebSocket,
 * EventSource, a service worker) and no window to open, cannot build or define again an RTCPeerConnection, while its
 * declared broker call works; an undeclared host is refused. An RTCPeerConnection taken from a fresh child frame (which the page lockdown does not
 * reach) gathers no ICE candidate of any kind, not even a host one, because of the window's WebRTC policy and the
 * session's black-hole proxy. A disabled plugin stops answering.
 * Run: npm run build, then npm run test:e2e -- extension-plugins
 */

import fs from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchApp, type Launched } from './helpers'

type Invoke = (method: string, ...args: unknown[]) => Promise<unknown>

const call = (page: Page, method: string, ...args: unknown[]): Promise<unknown> =>
  page.evaluate(
    ([m, a]) => (window as unknown as { skribly: { invoke: Invoke } }).skribly.invoke(m as string, ...(a as unknown[])),
    [method, args] as const
  )

const tryCall = (page: Page, method: string, ...args: unknown[]): Promise<{ ok: boolean; text: string }> =>
  page.evaluate(
    async ([m, a]) => {
      try {
        const value = await (window as unknown as { skribly: { invoke: Invoke } }).skribly.invoke(
          m as string,
          ...(a as unknown[])
        )
        return { ok: true, text: JSON.stringify(value) }
      } catch (error) {
        return { ok: false, text: String(error) }
      }
    },
    [method, args] as const
  )

interface Sample {
  name: string
  contributes: Record<string, unknown>
  handlers: string
  files?: Record<string, string>
  permissions?: unknown[]
}

const SAMPLES: Sample[] = [
  {
    name: 'sample-command',
    contributes: { commands: [{ id: 'hello', title: 'Hello' }] },
    handlers: "commands: { hello: () => 'command ran' }"
  },
  {
    name: 'sample-status',
    contributes: { statusItems: [{ id: 'days', title: 'Days' }] },
    handlers: "statusItems: { days: () => 'status 3' }"
  },
  {
    name: 'sample-task-hook',
    contributes: { taskHooks: [{ event: 'done' }] },
    handlers: 'taskHooks: { done: (task) => `task ${task.title}` }'
  },
  {
    name: 'sample-tracker-hook',
    contributes: { trackerHooks: [{ event: 'commentAdded' }] },
    handlers: 'trackerHooks: { commentAdded: (item) => `comment ${item.key}` }'
  },
  {
    name: 'sample-step',
    contributes: { pipelineSteps: [{ id: 'lint', title: 'Lint' }] },
    handlers: "pipelineSteps: { lint: async () => ({ ok: true, summary: 'step ok' }) }"
  },
  {
    name: 'sample-audit',
    contributes: { auditRules: [{ id: 'todo', title: 'TODO left', severity: 'low' }] },
    handlers: "auditRules: { todo: async () => [{ file: 'a.ts', line: 1, message: 'audit hit' }] }"
  },
  {
    name: 'sample-view',
    contributes: { views: [{ id: 'board', title: 'Board' }] },
    handlers: '',
    files: { 'views/board.html': '<!doctype html><title>Board</title><p id="hello">view page</p>\n' }
  },
  {
    name: 'sample-race',
    contributes: { views: [{ id: 'late', title: 'Late' }] },
    handlers: '',
    files: { 'views/late.html': '<!doctype html><title>Late</title><p id="hello">late page</p>\n' }
  },
  {
    name: 'sample-settings',
    contributes: { settingsSections: [{ id: 'prefs', title: 'Prefs' }] },
    handlers: '',
    files: { 'settings/prefs.html': '<!doctype html><title>Prefs</title><p id="hello">settings page</p>\n' }
  },
  {
    name: 'sample-language',
    contributes: { languages: [{ code: 'en', file: 'i18n/en.json' }], commands: [{ id: 'greet', title: 'Greet' }] },
    handlers: "commands: { greet: () => context.t('greeting', { who: 'Ada' }) }",
    files: { 'i18n/en.json': JSON.stringify({ greeting: 'Hello {who}' }) }
  },
  {
    name: 'sample-page-probe',
    contributes: { views: [{ id: 'probe', title: 'Probe page' }] },
    handlers: '',
    files: {
      'views/probe.html':
        '<!doctype html><title>Probe page</title><p id="hello">probe page</p><script src="probe.js"></script>\n',
      'views/probe.js': `(async () => {
        const out = {}
        try { await fetch('https://example.com/'); out.fetch = 'reached' } catch { out.fetch = 'blocked' }
        out.image = await new Promise((done) => {
          const image = new Image()
          image.onload = () => done('reached')
          image.onerror = () => done('blocked')
          image.src = 'https://example.com/favicon.ico'
          setTimeout(() => done('blocked'), 5000)
        })
        try { out.open = window.open('https://example.com/') ? 'opened' : 'blocked' } catch { out.open = 'blocked' }
        try {
          const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
          const kinds = new Set()
          peer.onicecandidate = (event) => { if (event.candidate) kinds.add(event.candidate.type) }
          peer.createDataChannel('x')
          await peer.setLocalDescription(await peer.createOffer())
          await new Promise((done) => setTimeout(done, 3000))
          peer.close()
          out.rtc = 'candidates:' + [...kinds].sort().join(',')
        } catch (e) { out.rtc = 'error ' + e.message }
        const frame = document.createElement('iframe')
        frame.src = 'https://example.com/'
        document.body.append(frame)
        await new Promise((done) => setTimeout(done, 1500))
        document.body.dataset.result = JSON.stringify(out)
        location.href = 'https://example.com/'
      })()
`
    }
  },
  {
    name: 'sample-probe',
    contributes: { commands: [{ id: 'probe', title: 'Probe' }] },
    permissions: [{ kind: 'network', hosts: ['api.example.com'] }],
    handlers: `commands: {
      probe: async () => {
        const out = { require: typeof require, process: typeof process }
        try { await fetch('https://example.com/'); out.fetch = 'reached' } catch { out.fetch = 'blocked' }
        try { await import('node:fs'); out.node = 'loaded' } catch { out.node = 'blocked' }
        try { out.open = window.open('https://example.com/') ? 'opened' : 'blocked' } catch { out.open = 'blocked' }
        try { await context.net.fetch('https://evil.example.org/'); out.undeclared = 'reached' } catch (e) { out.undeclared = e.message }
        try { new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.example.com:3478' }] }); out.rtc = 'built' } catch { out.rtc = 'blocked' }
        out.rtcName = typeof window.RTCPeerConnection
        try { window.RTCPeerConnection = function () {}; out.rtcRedefined = typeof window.RTCPeerConnection } catch { out.rtcRedefined = 'blocked' }
        out.socket = await new Promise((done) => {
          try {
            const socket = new WebSocket('wss://example.com/')
            socket.onopen = () => done('reached')
            socket.onerror = () => done('blocked')
            setTimeout(() => done('blocked'), 5000)
          } catch { done('blocked') }
        })
        out.events = await new Promise((done) => {
          try {
            const source = new EventSource('https://example.com/stream')
            source.onopen = () => done('reached')
            source.onerror = () => { source.close(); done('blocked') }
            setTimeout(() => done('blocked'), 5000)
          } catch { done('blocked') }
        })
        try { await navigator.serviceWorker.register('/index.mjs'); out.worker = 'registered' } catch { out.worker = 'blocked' }
        try {
          const frame = document.createElement('iframe')
          document.body.append(frame)
          const Peer = frame.contentWindow && frame.contentWindow.RTCPeerConnection
          if (typeof Peer !== 'function') out.frameRtc = 'blocked'
          else {
            const peer = new Peer({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
            const kinds = new Set()
            peer.onicecandidate = (event) => { if (event.candidate) kinds.add(event.candidate.type) }
            peer.createDataChannel('x')
            await peer.setLocalDescription(await peer.createOffer())
            await new Promise((done) => setTimeout(done, 3000))
            peer.close()
            out.frameRtc = 'candidates:' + [...kinds].sort().join(',')
          }
        } catch (e) { out.frameRtc = 'error ' + e.message }
        return out
      }
    }`
  }
]

function plant(dir: string, sample: Sample): void {
  const folder = path.join(dir, 'extensions', sample.name)
  const files: Record<string, string> = {
    'skribly-plugin.json': JSON.stringify({
      name: sample.name,
      displayName: sample.name,
      version: '1.0.0',
      description: `The ${sample.name} plugin of the end-to-end check.`,
      apiVersion: '^1.0',
      main: 'index.mjs',
      permissions: sample.permissions ?? [],
      contributes: sample.contributes
    }),
    'index.mjs': `export default { activate(context) { return { ${sample.handlers} } } }\n`,
    ...sample.files
  }
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true })
    fs.writeFileSync(path.join(folder, file), body)
  }
}

let launched: Launched

const AREA = { x: 40, y: 80, width: 420, height: 260 }

const inPage = (url: string, script: string): Promise<unknown> =>
  launched.app.evaluate(
    async ({ webContents }, [address, code]) => {
      const contents = webContents.getAllWebContents().find((w) => !w.isDestroyed() && w.getURL() === address)
      return contents ? contents.executeJavaScript(code) : undefined
    },
    [url, script] as const
  )

const sessionStatus = (name: string, url: string): Promise<number> =>
  launched.app.evaluate(
    async ({ session }, [plugin, address]) => (await session.fromPartition(`plugin:${plugin}`).fetch(address)).status,
    [name, url] as const
  )

const childViews = (): Promise<number> =>
  launched.app.evaluate(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.isVisible())?.contentView.children.length ?? -1
  )

const pageView = (url: string) =>
  launched.app.evaluate(({ BrowserWindow, session, webContents }, address) => {
    const contents = webContents.getAllWebContents().find((w) => !w.isDestroyed() && w.getURL() === address)
    if (!contents) return undefined
    const name = new URL(address).hostname
    const main = BrowserWindow.getAllWindows().find((w) => w.isVisible())
    const view = main?.contentView.children.find(
      (child) => 'webContents' in child && (child as { webContents: unknown }).webContents === contents
    )
    return {
      url: contents.getURL(),
      locked: contents.session === session.fromPartition(`plugin:${name}`),
      inMainWindow: Boolean(view),
      bounds: view?.getBounds(),
      subframes: contents.mainFrame.framesInSubtree.filter((f) => f !== contents.mainFrame).length,
      foreignFrames: contents.mainFrame.framesInSubtree.map((f) => f.origin).filter((o) => /^(https?|wss?):/.test(o))
    }
  }, url)

test.beforeAll(async () => {
  launched = await launchApp((dir) => SAMPLES.forEach((sample) => plant(dir, sample)))
})

test.afterAll(async () => {
  await launched.close()
})

test('a sample plugin of each kind loads, runs sandboxed and stops when disabled', async () => {
  const { page } = launched
  const listed = (await call(page, 'extPlugins')) as Array<{ name: string; ok: boolean; enabled: boolean }>
  expect(listed.map((p) => [p.name, p.ok, p.enabled])).toEqual(
    SAMPLES.map((s) => [s.name, true, false]).toSorted((a, b) => String(a[0]).localeCompare(String(b[0])))
  )

  const before = await tryCall(page, 'extPluginInvoke', 'sample-command', 'commands', 'hello')
  expect(before.ok).toBe(false)

  await SAMPLES.reduce<Promise<unknown>>(
    (previous, sample) =>
      previous.then(async () => {
        const review = (await call(page, 'extPluginReview', sample.name)) as { tree: string }
        return call(page, 'extPluginEnable', sample.name, sample.permissions ?? [], review.tree)
      }),
    Promise.resolve()
  )

  expect(await call(page, 'extPluginInvoke', 'sample-command', 'commands', 'hello')).toBe('command ran')
  expect(await call(page, 'extPluginInvoke', 'sample-status', 'statusItems', 'days')).toBe('status 3')
  expect(await call(page, 'extPluginInvoke', 'sample-task-hook', 'taskHooks', 'done', { title: 'Ship' })).toBe(
    'task Ship'
  )
  expect(
    await call(page, 'extPluginInvoke', 'sample-tracker-hook', 'trackerHooks', 'commentAdded', { key: 'SK-1' })
  ).toBe('comment SK-1')
  expect(await call(page, 'extPluginInvoke', 'sample-step', 'pipelineSteps', 'lint', { project: 'p' })).toEqual({
    ok: true,
    summary: 'step ok'
  })
  expect(
    await call(page, 'extPluginInvoke', 'sample-audit', 'auditRules', 'todo', { project: 'p', files: [] })
  ).toEqual([{ file: 'a.ts', line: 1, message: 'audit hit' }])
  expect(await call(page, 'extPluginInvoke', 'sample-language', 'commands', 'greet')).toBe('Hello Ada')

  const pages = [
    ['sample-view', 'views', 'board', 'view page'],
    ['sample-settings', 'settings', 'prefs', 'settings page']
  ] as const
  const shown = async ([name, kind, id, text]: (typeof pages)[number]): Promise<void> => {
    const url = (await call(page, 'extPluginPageShow', name, kind, id, AREA)) as string
    expect(url).toBe(`skribly-plugin://${name}/${kind}/${id}.html`)
    await expect.poll(() => inPage(url, "document.querySelector('#hello')?.textContent")).toBe(text)
    expect(await pageView(url)).toMatchObject({ locked: true, inMainWindow: true, bounds: AREA })
    expect(page.frames().some((f) => f.url().startsWith('skribly-plugin:'))).toBe(false)
  }
  await pages.reduce<Promise<void>>((previous, item) => previous.then(() => shown(item)), Promise.resolve())
  await call(page, 'extPluginPageClose')
  expect(await pageView('skribly-plugin://sample-settings/settings/prefs.html')).toBeUndefined()

  expect(await call(page, 'extPluginInvoke', 'sample-probe', 'commands', 'probe')).toEqual({
    require: 'undefined',
    process: 'undefined',
    fetch: 'blocked',
    node: 'blocked',
    open: 'blocked',
    undeclared: 'the host evil.example.org is not declared',
    rtc: 'blocked',
    rtcName: 'undefined',
    rtcRedefined: 'blocked',
    socket: 'blocked',
    events: 'blocked',
    worker: 'blocked',
    frameRtc: 'candidates:'
  })

  const probeUrl = (await call(page, 'extPluginPageShow', 'sample-page-probe', 'views', 'probe', AREA)) as string
  await expect.poll(() => inPage(probeUrl, 'document.body.dataset.result || null'), { timeout: 30_000 }).not.toBeNull()
  expect(JSON.parse(String(await inPage(probeUrl, 'document.body.dataset.result')))).toEqual({
    fetch: 'blocked',
    image: 'blocked',
    open: 'blocked',
    rtc: 'candidates:'
  })
  await new Promise((done) => setTimeout(done, 2000))
  expect(await pageView(probeUrl)).toMatchObject({ locked: true, url: probeUrl, subframes: 1, foreignFrames: [] })
  await call(page, 'extPluginPageClose')

  const viewUrl = 'skribly-plugin://sample-view/views/board.html'
  expect(await sessionStatus('sample-view', viewUrl)).toBe(200)
  await call(page, 'extPluginPageShow', 'sample-view', 'views', 'board', AREA)
  await expect.poll(() => inPage(viewUrl, "document.querySelector('#hello')?.textContent")).toBe('view page')
  await call(page, 'extPluginDisable', 'sample-view')
  expect(await pageView(viewUrl)).toBeUndefined()
  expect(await sessionStatus('sample-view', viewUrl)).toBe(404)

  const raceUrl = 'skribly-plugin://sample-race/views/late.html'
  await page.evaluate(
    ([area]) => {
      const invoke = (window as unknown as { skribly: { invoke: Invoke } }).skribly.invoke
      return Promise.allSettled([
        invoke('extPluginPageShow', 'sample-race', 'views', 'late', area),
        invoke('extPluginDisable', 'sample-race')
      ])
    },
    [AREA] as const
  )
  await new Promise((done) => setTimeout(done, 1500))
  expect(await pageView(raceUrl)).toBeUndefined()
  expect(await childViews()).toBe(0)
  expect(await sessionStatus('sample-race', raceUrl)).toBe(404)

  await call(page, 'extPluginDisable', 'sample-command')
  const after = await tryCall(page, 'extPluginInvoke', 'sample-command', 'commands', 'hello')
  expect(after.ok).toBe(false)
  const windows = await launched.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((w) => w.isVisible())
  )
  expect(windows.filter(Boolean)).toHaveLength(1)
})
