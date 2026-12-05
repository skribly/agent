/*
 * Tests of the plugin runtime without Electron: what the `skribly-plugin:` scheme serves (src/main/plugin-host/serve.ts:
 * pages as sandboxed documents, the own-page rule of the page view's navigation and its window bounds),
 * the app's side of the protocol with its time limits (connection.ts) and the plugin service of the app
 * (src/main/services/plugins.ts) running the sample plugin of test/fixtures/plugins over an in-memory port pair with the
 * real host of src/plugin-host. The service refuses a plugin that is not enabled, enables with declared grants, runs a
 * command and a status item, keeps a plugin that writes its own data enabled, stops and refuses a plugin whose code
 * changed, sends hooks only to plugins that declare them, serves pages only of enabled plugins, commits every enabled
 * state with real git in the app's own repository, never one in the plugin folder (the review diff includes new files,
 * a roll back restores a commit as a new one and turns the plugin off), enables only the tree the review showed (a
 * file changed between the review and the enable is refused, nothing is enabled and the folder returns to the last
 * enabled commit; an ignored file still shows in the review; an unchanged plugin enables), serves the plugin scheme
 * only while the plugin is enabled and unchanged, closes the open page on every path that turns a plugin off (a
 * refused enable included), runs the plugin's own tests on request and moves a removed plugin to the trash.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runPluginHost } from '../src/plugin-host/host'
import { connectPlugin, type ConnectOptions } from '../src/main/plugin-host/connection'
import {
  HOST_PAGE,
  HOST_SCRIPT,
  isOwnPage,
  pageBounds,
  PLUGIN_CSP,
  PLUGIN_PAGE_CSP,
  realInsideData,
  serveEnabled,
  servePlugin
} from '../src/main/plugin-host/serve'
import { createPluginService, type PluginServiceOptions, type Started } from '../src/main/services/plugins'
import { createPluginGit, ENABLED_TAG } from '../src/main/services/plugin-git'
import { spawnSync } from 'node:child_process'
import type { FromHost, Port, ToHost } from '../src/shared/plugin-host-protocol'
import type { BrokerRun } from '../src/main/plugin-host/broker'
import { validateManifest, type PluginManifest, type PluginPermission } from '../src/shared/plugin-api'

const FIXTURE = path.join(__dirname, 'fixtures', 'plugins', 'sprint-panel')

let tmp: string
let base: string
let folder: string

const send = <T>(listeners: Array<(message: T) => void>, message: T) =>
  queueMicrotask(() => listeners.forEach((listener) => listener(structuredClone(message))))

function pair(): { app: Port<ToHost, FromHost>; host: Port<FromHost, ToHost> } {
  const toHost: Array<(message: ToHost) => void> = []
  const toApp: Array<(message: FromHost) => void> = []
  return {
    app: { post: (message) => send(toHost, message), onMessage: (listener) => void toApp.push(listener) },
    host: { post: (message) => send(toApp, message), onMessage: (listener) => void toHost.push(listener) }
  }
}

const load = (main: string) => import(pathToFileURL(main).href) as Promise<{ default?: unknown }>

function manifestOf(dir: string): PluginManifest {
  const checked = validateManifest(JSON.parse(fs.readFileSync(path.join(dir, 'skribly-plugin.json'), 'utf8')))
  if (!checked.ok) throw new Error(checked.problems.join('; '))
  return checked.manifest
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-runtime-'))
  base = path.join(tmp, 'extensions')
  folder = path.join(base, 'sprint-panel')
  fs.cpSync(FIXTURE, folder, { recursive: true })
})

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

const serve = (url: string, data: string[] = ['data']) =>
  servePlugin(url, { name: 'sprint-panel', base, data, hostScript: () => 'host()' })

describe('the plugin scheme', () => {
  it('serves the plugin entry with its type and a closed policy', () => {
    const served = serve('skribly-plugin://sprint-panel/lib/index.mjs')
    expect(served.status).toBe(200)
    expect(served.headers['Content-Type']).toContain('text/javascript')
    expect(served.headers['Content-Security-Policy']).toBe(PLUGIN_CSP)
    expect(PLUGIN_CSP).toContain("connect-src 'none'")
    expect(String(served.body)).toContain('activate(context)')
  })

  it('serves the host page and the host script on the reserved paths', () => {
    expect(String(serve(`skribly-plugin://sprint-panel/${HOST_PAGE}`).body)).toContain(`/${HOST_SCRIPT}`)
    expect(serve(`skribly-plugin://sprint-panel/${HOST_PAGE}`).headers['Content-Security-Policy']).toBe(PLUGIN_CSP)
    expect(serve(`skribly-plugin://sprint-panel/${HOST_SCRIPT}`).body).toBe('host()')
  })

  it('serves a page of the plugin as a sandboxed document with scripts only', () => {
    fs.mkdirSync(path.join(folder, 'views'))
    fs.writeFileSync(path.join(folder, 'views', 'sprint.html'), '<!doctype html><p>page</p>')
    const page = serve('skribly-plugin://sprint-panel/views/sprint.html')
    expect(page.status).toBe(200)
    expect(page.headers['Content-Security-Policy']).toBe(PLUGIN_PAGE_CSP)
    expect(PLUGIN_PAGE_CSP).toBe(`${PLUGIN_CSP}; sandbox allow-scripts`)
  })

  it('lets a page view move only between pages of its own plugin', () => {
    expect(isOwnPage('skribly-plugin://sprint-panel/views/sprint.html', 'sprint-panel')).toBe(true)
    expect(isOwnPage('skribly-plugin://sprint-panel/settings/prefs.html#top', 'sprint-panel')).toBe(true)
    for (const url of [
      'https://example.com/',
      'http://sprint-panel/views/sprint.html',
      'skribly-plugin://other-plugin/views/sprint.html',
      `skribly-plugin://sprint-panel/${HOST_PAGE}`,
      'skribly-plugin://sprint-panel/.env',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'about:blank',
      'not a url'
    ])
      expect({ url, own: isOwnPage(url, 'sprint-panel') }).toEqual({ url, own: false })
  })

  it('turns the reported page area into whole window pixels, or nothing without an area', () => {
    expect(pageBounds({ x: 10.4, y: 20.6, width: 300, height: 200 }, 1)).toEqual({
      x: 10,
      y: 21,
      width: 300,
      height: 200
    })
    expect(pageBounds({ x: 10, y: 20, width: 300, height: 200 }, 1.25)).toEqual({
      x: 13,
      y: 25,
      width: 375,
      height: 250
    })
    expect(pageBounds(null, 1)).toBeUndefined()
    expect(pageBounds({ x: 0, y: 0, width: 0.2, height: 100 }, 1)).toBeUndefined()
    expect(pageBounds({ x: Number.NaN, y: 0, width: 10, height: 10 }, 1)).toBeUndefined()
  })

  it('refuses another plugin, a way out, hidden files, data, unknown types and links', () => {
    fs.writeFileSync(path.join(folder, '.env'), 'x')
    fs.writeFileSync(path.join(folder, 'notes.exe'), 'x')
    fs.symlinkSync(path.join(folder, 'lib', 'index.mjs'), path.join(folder, 'lib', 'link.mjs'))
    for (const url of [
      'skribly-plugin://other-plugin/lib/index.mjs',
      'skribly-plugin://sprint-panel/../outside.js',
      'skribly-plugin://sprint-panel/%2e%2e/outside.js',
      'skribly-plugin://sprint-panel/.env',
      'skribly-plugin://sprint-panel/data/sprint.json',
      'skribly-plugin://sprint-panel/notes.exe',
      'skribly-plugin://sprint-panel/lib/link.mjs',
      'skribly-plugin://sprint-panel/lib/missing.mjs',
      'https://sprint-panel/lib/index.mjs'
    ])
      expect({ url, status: serve(url).status }).toEqual({ url, status: 404 })
  })
})

const caseBlind = (): boolean => {
  const probe = path.join(tmp, 'CaseProbe')
  fs.mkdirSync(probe)
  return fs.existsSync(path.join(tmp, 'caseprobe'))
}

describe('the plugin scheme against other spellings of the data folder', () => {
  beforeEach(() => fs.writeFileSync(path.join(folder, 'data', 'evil.mjs'), 'export default {}\n'))

  it('refuses case variants of a data path on every file system', () => {
    for (const spelling of ['data', 'Data', 'DATA', 'dAtA'])
      expect({ spelling, status: serve(`skribly-plugin://sprint-panel/${spelling}/evil.mjs`).status }).toEqual({
        spelling,
        status: 404
      })
  })

  it('refuses a declared data path spelled in another case than the folder on disk', () => {
    expect(serve('skribly-plugin://sprint-panel/data/evil.mjs', ['DATA']).status).toBe(404)
    expect(serve('skribly-plugin://sprint-panel/data/evil.mjs', ['Data/']).status).toBe(404)
  })

  it('refuses the other Unicode form of a data path', () => {
    const nfc = 'dan\u00e9'
    const nfd = 'dane\u0301'
    fs.mkdirSync(path.join(folder, nfc))
    fs.writeFileSync(path.join(folder, nfc, 'x.mjs'), 'export default {}\n')
    for (const spelling of [nfc, nfd])
      expect(serve(`skribly-plugin://sprint-panel/${encodeURIComponent(spelling)}/x.mjs`, [nfc]).status).toBe(404)
    expect(serve(`skribly-plugin://sprint-panel/${encodeURIComponent(nfc)}/x.mjs`, [nfd]).status).toBe(404)
  })

  it('refuses a data path with a trailing dot or space, as Windows reads it', () => {
    for (const spelling of ['data.', 'data ', 'data. .', 'Data..'])
      expect(serve(`skribly-plugin://sprint-panel/${encodeURIComponent(spelling)}/evil.mjs`).status).toBe(404)
  })

  it('refuses a link from the code area into the data folder', () => {
    fs.symlinkSync(path.join(folder, 'data', 'evil.mjs'), path.join(folder, 'lib', 'evil.mjs'))
    fs.symlinkSync(path.join(folder, 'data'), path.join(folder, 'code'))
    expect(serve('skribly-plugin://sprint-panel/lib/evil.mjs').status).toBe(404)
    expect(serve('skribly-plugin://sprint-panel/code/evil.mjs').status).toBe(404)
    expect(realInsideData(folder, 'lib/evil.mjs', ['data'])).toBe(true)
  })

  it('compares real paths, so the folder on disk decides on a case-insensitive file system', () => {
    expect(realInsideData(folder, 'lib/index.mjs', ['data'])).toBe(false)
    expect(realInsideData(folder, 'data/evil.mjs', ['data'])).toBe(true)
    if (!caseBlind()) return
    expect(realInsideData(folder, 'DATA/evil.mjs', ['Data'])).toBe(true)
    expect(realInsideData(folder, 'data/evil.mjs', ['DATA'])).toBe(true)
  })
})

describe('the connection', () => {
  let entries = 0
  const connect = (code: string, extra: Partial<ConnectOptions> = {}) => {
    entries += 1
    const entry = path.join(folder, 'lib', `test-${entries}.mjs`)
    fs.writeFileSync(entry, code)
    const { app, host } = pair()
    runPluginHost(host, load)
    return connectPlugin(app, {
      manifest: manifestOf(folder),
      main: entry,
      language: 'en',
      texts: {},
      apiVersion: '1.0.0',
      broker: async () => null,
      ...extra
    })
  }

  it('times out a handler that never answers', async () => {
    const connection = connect(
      "export default { activate: () => ({ commands: { 'sprint.refresh': () => new Promise(() => {}) } }) }\n",
      { invokeTimeoutMs: 50 }
    )
    await expect(connection.ready).resolves.toMatchObject({ handlers: { commands: ['sprint.refresh'] } })
    await expect(connection.invoke('commands', 'sprint.refresh')).rejects.toThrow('did not answer within')
  })

  it('reports a plugin that does not start in time and one whose activate throws', async () => {
    const slow = connect('export default { activate: () => new Promise(() => {}) }\n', { activateTimeoutMs: 50 })
    await expect(slow.ready).rejects.toThrow('the plugin did not start in time')
    const broken = connect("export default { activate: () => { throw new Error('boom') } }\n")
    await expect(broken.ready).rejects.toThrow('boom')
    expect(broken.failed()).toBe('boom')
  })

  it('refuses a handler that is not declared and rejects after stop', async () => {
    const connection = connect('export default { activate: () => ({ commands: { other: () => 1 } }) }\n')
    await expect(connection.ready).resolves.toMatchObject({ undeclared: ['commands.other'] })
    await expect(connection.invoke('commands', 'other')).rejects.toThrow('no declared handler commands.other')
    await connection.stop()
    expect(connection.failed()).toBe('the plugin was stopped')
  })
})

const realRun: BrokerRun = async (program, args, options) => {
  const result = spawnSync(program, args, {
    cwd: options.cwd,
    timeout: options.timeoutMs,
    encoding: 'utf8',
    env: { ...process.env, ...options.env }
  })
  return { code: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

const repoOf = (): string => path.join(tmp, 'plugin-repos', 'sprint-panel.git')

const gitOut = (args: string[]): string =>
  spawnSync('git', [`--git-dir=${repoOf()}`, ...args], { cwd: folder, encoding: 'utf8' }).stdout.trim()

describe('the plugin service', () => {
  const trashed: string[] = []
  const requests: string[] = []
  const closed: string[] = []
  let started = 0

  const options = (): PluginServiceOptions => ({
    base,
    start: (root, given): Started => {
      started += 1
      const { app, host } = pair()
      runPluginHost(host, load)
      const connection = connectPlugin(app, {
        ...given,
        main: path.join(root, given.manifest.name, given.mainFile)
      })
      return { connection, stop: () => connection.stop() }
    },
    request: async (url) => {
      requests.push(url)
      return { status: 200, headers: {}, text: 'ok' }
    },
    run: async () => ({ code: 0, stdout: 'git version 2.50.0', stderr: '' }),
    git: createPluginGit(realRun, path.join(tmp, 'plugin-repos')),
    language: () => 'pl',
    trash: async (dir) => {
      trashed.push(dir)
      fs.rmSync(dir, { recursive: true })
    },
    closePage: (name) => void closed.push(name),
    now: () => new Date('2026-12-04T12:00:00Z')
  })
  const make = () => createPluginService(options())
  const enable = async (service: ReturnType<typeof make>, granted: PluginPermission[]) =>
    service.enable('sprint-panel', granted, (await service.review('sprint-panel')).tree)

  beforeEach(() => {
    trashed.length = 0
    requests.length = 0
    closed.length = 0
    started = 0
  })

  it('refuses to run a plugin until it is enabled with declared grants', async () => {
    const service = make()
    const [listed] = await service.list()
    expect(listed).toMatchObject({ name: 'sprint-panel', ok: true, enabled: false, running: false })
    await expect(service.invoke('sprint-panel', 'statusItems', 'sprint.days')).rejects.toThrow('nie jest włączona')
    await expect(enable(service, [{ kind: 'network', hosts: ['evil.example.org'] }])).rejects.toThrow('nie deklaruje')
    expect(started).toBe(0)
  })

  it('runs the status item and the command, and stays enabled after writing its data', async () => {
    const service = make()
    const declared = manifestOf(folder).permissions
    await enable(service, declared)
    expect(await service.invoke('sprint-panel', 'statusItems', 'sprint.days')).toBe('Zostało dni: 3')
    expect(await service.invoke('sprint-panel', 'commands', 'sprint.refresh')).toEqual({
      status: 200,
      git: 'git version 2.50.0'
    })
    expect(requests).toEqual(['https://api.example.com/sprint'])
    const [after] = await service.list()
    expect(after).toMatchObject({ enabled: true, changed: false, running: true })
    expect(started).toBe(1)
    await expect(service.invoke('sprint-panel', 'commands', 'sprint.secret')).rejects.toThrow('no declared handler')
  })

  it('logs a refusal of the broker for the review page', async () => {
    const service = make()
    await enable(service, [{ kind: 'files', paths: ['data'], write: false }])
    await expect(service.invoke('sprint-panel', 'commands', 'sprint.refresh')).rejects.toThrow(
      'the path data/refreshed.txt is granted for reading only'
    )
    const [listed] = await service.list()
    expect(listed.log.map((line) => line.message)).toContain(
      'plugin call refused: the path data/refreshed.txt is granted for reading only'
    )
  })

  it('stops and refuses a plugin whose code changed after it was enabled', async () => {
    const service = make()
    await enable(service, manifestOf(folder).permissions)
    await service.invoke('sprint-panel', 'statusItems', 'sprint.days')
    fs.appendFileSync(path.join(folder, 'lib', 'index.mjs'), '\n')
    const [listed] = await service.list()
    expect(listed).toMatchObject({ enabled: false, changed: true, running: false })
    await expect(service.invoke('sprint-panel', 'statusItems', 'sprint.days')).rejects.toThrow('nie jest włączona')
  })

  it('sends a hook only to enabled plugins that declare it', async () => {
    const service = make()
    await service.dispatch('taskHooks', 'done', { title: 'Ship it' })
    expect(started).toBe(0)
    await enable(service, manifestOf(folder).permissions)
    await service.dispatch('taskHooks', 'started', { title: 'Ship it' })
    expect(started).toBe(0)
    await service.dispatch('taskHooks', 'done', { title: 'Ship it' })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const [listed] = await service.list()
    expect(listed.log.map((line) => line.message)).toContain('done Ship it')
  })

  it('gives the page of a declared view of an enabled plugin only', async () => {
    const service = make()
    expect(service.dataOf('sprint-panel')).toBeUndefined()
    expect(() => service.page('sprint-panel', 'views', 'sprint')).toThrow('nie jest włączona')
    await enable(service, [])
    expect(service.dataOf('sprint-panel')).toEqual(['data'])
    expect(() => service.page('sprint-panel', 'views', 'sprint')).toThrow('nie deklaruje tej strony')
  })

  it('commits every enabled state, shows the change since then and rolls back as a new commit', async () => {
    const service = make()
    const first = await service.review('sprint-panel')
    expect(first.base).toBeUndefined()
    expect(first.diff).toContain('lib/index.mjs')
    await enable(service, manifestOf(folder).permissions)
    expect(fs.existsSync(path.join(folder, '.git'))).toBe(false)
    const enabled = gitOut(['rev-parse', ENABLED_TAG])
    expect(gitOut(['log', '-1', '--format=%s'])).toBe('enable 0.1.0')
    expect((await service.review('sprint-panel')).diff).toBe('')
    fs.writeFileSync(path.join(folder, 'lib', 'extra.mjs'), 'export const extra = 1\n')
    fs.appendFileSync(path.join(folder, 'lib', 'index.mjs'), '\n')
    const changed = await service.review('sprint-panel')
    expect(changed.base).toBe(enabled)
    expect(changed.diff).toContain('lib/extra.mjs')
    expect(changed.history.find((c) => c.enabled)?.sha).toBe(enabled)
    const [after] = await service.rollback('sprint-panel', enabled)
    expect(after).toMatchObject({ enabled: false })
    expect(fs.existsSync(path.join(folder, 'lib', 'extra.mjs'))).toBe(false)
    expect(gitOut(['log', '-3', '--format=%s']).split('\n')).toEqual([
      `roll back to ${enabled.slice(0, 12)}`,
      'before roll back',
      'enable 0.1.0'
    ])
    await expect(service.rollback('sprint-panel', 'not-a-sha')).rejects.toThrow('identyfikator')
    await expect(service.rollback('sprint-panel', 'abcdef1234567')).rejects.toThrow('nie ma w historii')
  })

  it('refuses an enable when a file changed between the review and the enable, and enables nothing', async () => {
    const service = make()
    const first = await service.review('sprint-panel')
    fs.appendFileSync(path.join(folder, 'lib', 'index.mjs'), '\nexport const sneaked = 1\n')
    await expect(service.enable('sprint-panel', manifestOf(folder).permissions, first.tree)).rejects.toThrow(
      'zmieniła się od przeglądu'
    )
    const [refused] = await service.list()
    expect(refused).toMatchObject({ enabled: false, running: false })
    expect(fs.existsSync(path.join(base, 'plugin-grants.json'))).toBe(false)
    expect(gitOut(['tag', '--list', ENABLED_TAG])).toBe('')
    expect(gitOut(['log', '-1', '--format=%s'])).toBe('changed after review')
    await expect(service.invoke('sprint-panel', 'statusItems', 'sprint.days')).rejects.toThrow('nie jest włączona')
    expect(started).toBe(0)

    await enable(service, manifestOf(folder).permissions)
    const enabled = gitOut(['rev-parse', ENABLED_TAG])
    const second = await service.review('sprint-panel')
    fs.writeFileSync(path.join(folder, 'lib', 'late.mjs'), 'export const late = 1\n')
    await expect(service.enable('sprint-panel', [], second.tree)).rejects.toThrow('wróciły do ostatniej włączonej')
    expect(fs.existsSync(path.join(folder, 'lib', 'late.mjs'))).toBe(false)
    expect(gitOut(['rev-parse', ENABLED_TAG])).toBe(enabled)
    const [after] = await service.list()
    expect(after).toMatchObject({ enabled: false })
    expect(gitOut(['log', '-3', '--format=%s']).split('\n')).toEqual([
      `roll back to ${enabled.slice(0, 12)}`,
      'before roll back',
      'changed after review'
    ])
    expect(gitOut(['show', 'HEAD~2:lib/late.mjs'])).toBe('export const late = 1')
    await expect(service.enable('sprint-panel', [], 'not-a-tree')).rejects.toThrow('Najpierw przejrzyj')
  })

  it('enables an unchanged plugin from the reviewed tree, with an ignored file shown in the review', async () => {
    const service = make()
    fs.writeFileSync(path.join(folder, '.gitignore'), 'lib/hidden.mjs\n')
    fs.writeFileSync(path.join(folder, 'lib', 'hidden.mjs'), 'export const hidden = 1\n')
    const review = await service.review('sprint-panel')
    expect(review.tree).toMatch(/^[0-9a-f]{40}$/)
    expect(review.diff).toContain('lib/hidden.mjs')
    await service.enable('sprint-panel', manifestOf(folder).permissions, review.tree)
    expect(gitOut(['rev-parse', `${ENABLED_TAG}^{tree}`])).toBe(review.tree)
    expect(gitOut(['log', '-1', '--format=%s'])).toBe('enable 0.1.0')
    const [listed] = await service.list()
    expect(listed).toMatchObject({ enabled: true, changed: false })
    expect(await service.invoke('sprint-panel', 'statusItems', 'sprint.days')).toBe('Zostało dni: 3')
  })

  it('serves the scheme of a plugin only while it is enabled and unchanged', async () => {
    const service = make()
    const url = 'skribly-plugin://sprint-panel/lib/index.mjs'
    const gated = () =>
      serveEnabled(url, { name: 'sprint-panel', base, dataOf: (n) => service.dataOf(n), hostScript: () => 'host()' })
        .status
    expect(gated()).toBe(404)
    await enable(service, manifestOf(folder).permissions)
    expect(gated()).toBe(200)
    await service.disable('sprint-panel')
    expect(gated()).toBe(404)
    expect(closed).toContain('sprint-panel')
    await enable(service, manifestOf(folder).permissions)
    fs.appendFileSync(path.join(folder, 'lib', 'index.mjs'), '\n')
    expect(gated()).toBe(404)
  })

  it('closes the open page on every path that turns the plugin off', async () => {
    const service = make()
    await enable(service, manifestOf(folder).permissions)
    expect(closed).toEqual([])
    const review = await service.review('sprint-panel')
    fs.writeFileSync(path.join(folder, 'lib', 'late.mjs'), 'export const late = 1\n')
    await expect(service.enable('sprint-panel', [], review.tree)).rejects.toThrow('zmieniła się od przeglądu')
    expect(closed).toEqual(['sprint-panel'])
    await enable(service, manifestOf(folder).permissions)
    fs.appendFileSync(path.join(folder, 'lib', 'index.mjs'), '\n')
    closed.length = 0
    await service.list()
    expect(closed).toEqual(['sprint-panel'])
    closed.length = 0
    await service.rollback('sprint-panel', gitOut(['rev-parse', ENABLED_TAG]))
    await service.remove('sprint-panel')
    expect(closed.filter((n) => n === 'sprint-panel').length).toBeGreaterThanOrEqual(2)
  })

  it('runs the plugin tests only on request, with node --test when there is no npm script', async () => {
    fs.mkdirSync(path.join(folder, 'test'))
    fs.writeFileSync(
      path.join(folder, 'test', 'days.test.mjs'),
      "import test from 'node:test'\nimport assert from 'node:assert'\ntest('days', () => assert.equal(1, 1))\n"
    )
    const service = createPluginService({ ...options(), run: realRun })
    const run = await service.test('sprint-panel')
    expect(run).toMatchObject({ command: 'node --test', code: 0 })
    expect(run.output).toContain('pass 1')
  })

  it('disables, then removes the plugin to the trash and forgets it', async () => {
    const service = make()
    await enable(service, manifestOf(folder).permissions)
    await service.invoke('sprint-panel', 'statusItems', 'sprint.days')
    const [disabled] = await service.disable('sprint-panel')
    expect(disabled).toMatchObject({ enabled: false, running: false })
    expect(await service.remove('sprint-panel')).toEqual([])
    expect(trashed).toEqual([folder, repoOf()])
  })
})
