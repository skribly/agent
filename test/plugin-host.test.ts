/*
 * Tests of the plugin host and broker (src/main/plugin-host/broker.ts, src/plugin-host/host.ts) with the sample plugin of test/fixtures/plugins, copied
 * into a temporary extensions folder and run over an in-memory port pair: discovery finds it ready, activate reports
 * only the declared handlers (the undeclared command is named and dropped), the status item reads its data file and
 * speaks Polish, the command writes inside the plugin, reaches the declared host without following redirects and
 * runs git with an argument list, and the hook logs. The broker refuses a path that leaves the plugin, an undeclared
 * host or program, and anything declared but not granted, logging each refusal. A broken entry is reported as failed.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginPermission } from '../src/shared/plugin-api'
import { discoverPlugins } from '../src/main/services/plugin-discovery'
import { createPluginBroker, type BrokerRequest, type BrokerRun } from '../src/main/plugin-host/broker'
import { runPluginHost } from '../src/plugin-host/host'
import {
  declaredHandlers,
  type FromHost,
  type HandlerKind,
  type HandlerMap,
  type Port,
  type ToHost
} from '../src/shared/plugin-host-protocol'

const FIXTURE = path.join(__dirname, 'fixtures', 'plugins', 'sprint-panel')

let tmp: string
let base: string
let folder: string

type Log = { level: string; message: string; fields: Record<string, unknown> }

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

async function start(granted?: PluginPermission[], main?: string) {
  const [found] = discoverPlugins(base)
  if (!found?.ok) throw new Error('the sample plugin is not ready')
  const logs: Log[] = []
  const fetches: Array<{ url: string; redirect: string }> = []
  const runs: Array<{ program: string; args: string[]; cwd: string }> = []
  const fetcher: BrokerRequest = async (url, init) => {
    fetches.push({ url, redirect: init.redirect })
    return { status: 200, headers: {}, text: 'ok' }
  }
  const runner: BrokerRun = async (program, args, options) => {
    runs.push({ program, args, cwd: options.cwd })
    return { code: 0, stdout: 'git version 2.50.0', stderr: '' }
  }
  const broker = createPluginBroker({
    name: found.name,
    folder: found.folder,
    declared: found.manifest.permissions,
    granted: granted ?? found.manifest.permissions,
    request: fetcher,
    run: runner,
    log: (level, message, fields) => void logs.push({ level, message, fields })
  })
  const { app, host } = pair()
  runPluginHost(host, (entry) => import(pathToFileURL(entry).href))
  let next = 0
  const results = new Map<number, (message: Extract<FromHost, { type: 'result' }>) => void>()
  const ready = new Promise<Extract<FromHost, { type: 'ready' | 'failed' }>>((resolve) =>
    app.onMessage((message) => {
      if (message.type === 'ready' || message.type === 'failed') resolve(message)
      else if (message.type === 'result') results.get(message.id)?.(message)
      else if (message.type === 'call')
        broker(message.call, message.args).then(
          (value) => app.post({ type: 'answer', id: message.id, ok: true, value }),
          (error: Error) => app.post({ type: 'answer', id: message.id, ok: false, error: error.message })
        )
    })
  )
  app.post({
    type: 'activate',
    main: main ?? path.join(found.folder, found.manifest.main),
    name: found.name,
    apiVersion: '1.0.0',
    language: 'pl',
    texts: JSON.parse(fs.readFileSync(path.join(found.folder, 'i18n', 'pl.json'), 'utf8')) as Record<string, string>
  })
  const invoke = (kind: HandlerKind, key: string, input: unknown = null) =>
    new Promise<Extract<FromHost, { type: 'result' }>>((resolve) => {
      next += 1
      results.set(next, resolve)
      app.post({ type: 'invoke', id: next, kind, key, input })
    })
  return { found, ready: await ready, invoke, logs, fetches, runs, broker }
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-host-'))
  base = path.join(tmp, 'extensions')
  folder = path.join(base, 'sprint-panel')
  fs.cpSync(FIXTURE, folder, { recursive: true })
  fs.writeFileSync(path.join(tmp, 'outside.txt'), 'secret')
})

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('plugin host', () => {
  it('activates the sample plugin and keeps only the handlers its manifest declares', async () => {
    const { found, ready } = await start()
    expect(ready.type).toBe('ready')
    const reported = (ready as { handlers: HandlerMap }).handlers
    expect(reported.commands).toEqual(['sprint.refresh', 'sprint.secret'])
    const { handlers, undeclared } = declaredHandlers(found.manifest.contributes, reported)
    expect(handlers).toEqual({
      commands: ['sprint.refresh'],
      taskHooks: ['done'],
      trackerHooks: [],
      pipelineSteps: [],
      auditRules: [],
      statusItems: ['sprint.days']
    })
    expect(undeclared).toEqual(['commands.sprint.secret'])
  })

  it('runs the status item, the command and the hook through the broker', async () => {
    const { invoke, logs, fetches, runs } = await start()
    expect(await invoke('statusItems', 'sprint.days')).toMatchObject({ ok: true, value: 'Zostało dni: 3' })
    expect(await invoke('commands', 'sprint.refresh')).toMatchObject({
      ok: true,
      value: { status: 200, git: 'git version 2.50.0' }
    })
    expect(fs.readFileSync(path.join(folder, 'data', 'refreshed.txt'), 'utf8')).toBe('now')
    expect(fetches).toEqual([{ url: 'https://api.example.com/sprint', redirect: 'manual' }])
    expect(runs).toEqual([{ program: 'git', args: ['--version'], cwd: folder }])
    expect(await invoke('taskHooks', 'done', { title: 'Ship it' })).toMatchObject({ ok: true })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(logs).toContainEqual({ level: 'info', message: 'done Ship it', fields: { plugin: 'sprint-panel' } })
    expect(await invoke('commands', 'nothing')).toEqual({
      type: 'result',
      id: 4,
      ok: false,
      error: 'no handler for commands.nothing'
    })
  })

  it('refuses a path outside the plugin and logs it', async () => {
    const { invoke, logs } = await start()
    const result = await invoke('commands', 'sprint.secret')
    expect(result).toMatchObject({ ok: false, error: "the path ../../outside.txt leaves the plugin's folder" })
    expect(logs).toContainEqual({
      level: 'warn',
      message: 'plugin call refused',
      fields: { plugin: 'sprint-panel', reason: "the path ../../outside.txt leaves the plugin's folder" }
    })
  })

  it('refuses undeclared hosts and programs, and what is declared but not granted', async () => {
    const { broker } = await start([{ kind: 'files', paths: ['data'], write: false }])
    await expect(broker('http', ['https://evil.example.org/'])).rejects.toThrow(
      'the host evil.example.org is not declared'
    )
    await expect(broker('http', ['https://api.example.com/'])).rejects.toThrow(
      'the host api.example.com is not granted'
    )
    await expect(broker('programs.run', ['rm', ['-rf', '/']])).rejects.toThrow('the program rm is not declared')
    await expect(broker('programs.run', ['git', ['status']])).rejects.toThrow('the program git is not granted')
    await expect(broker('files.write', ['data/x.txt', 'x'])).rejects.toThrow(
      'the path data/x.txt is granted for reading only'
    )
    await expect(broker('files.read', ['data/sprint.json'])).resolves.toContain('"days": 3')
    await expect(broker('files.read', ['data/missing.json'])).rejects.toThrow(
      'the path data/missing.json does not exist'
    )
  })

  it('refuses a symbolic link inside the plugin and a program folder outside it', async () => {
    fs.symlinkSync(path.join(tmp, 'outside.txt'), path.join(folder, 'data', 'link.txt'))
    const { broker } = await start()
    await expect(broker('files.read', ['data/link.txt'])).rejects.toThrow(
      'the path data/link.txt is a symbolic link, leaves the plugin or is larger than 1 MB'
    )
    await expect(broker('programs.run', ['git', ['status'], { cwd: '../..' }])).rejects.toThrow(
      'the folder ../.. leaves the plugin'
    )
  })

  it('reports an entry that is not a plugin as failed', async () => {
    const broken = path.join(folder, 'lib', 'broken.mjs')
    fs.writeFileSync(broken, 'export default 42\n')
    const { ready } = await start(undefined, broken)
    expect(ready).toEqual({
      type: 'failed',
      error: 'the entry file does not export a plugin made with definePlugin'
    })
  })
})
