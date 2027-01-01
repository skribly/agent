/*
 * The automated update test of every platform path against a local feed. A local HTTP server lays out the
 * GitHub Releases of skribly/agent with two prereleases, v1.1.0-beta.1 (the installed version) and v1.1.0-beta.2, and
 * the app's updater (src/main/services/updater.ts) reads it on the beta channel. macOS goes through the app's own
 * updater: releases.atom, latest-mac.yml, the zip of its architecture, the SHA-512 check and the install script that
 * relaunches the app. Windows (NSIS), the Linux AppImage, deb and rpm go through the real electron-updater classes
 * with a plain Node HTTP executor, the feed of src/shared/update-feed.ts pointed at the local host. Each path ends in
 * the "restart to update" state (ready) with the downloaded file equal to the served one, says "none" when the
 * installed version is already the newest, and ends in an error when the file does not match its SHA-512. No request
 * carries an Authorization header. Differential downloads are off: they depend on the installed file, not the feed.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type * as ChildProcess from 'node:child_process'
import { configureRequestOptions, configureRequestUrl, HttpExecutor, type DownloadOptions } from 'builder-util-runtime'
import type * as Updater from 'electron-updater'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateState } from '../../src/shared/types'

const h = vi.hoisted(() => ({
  version: '1.1.0-beta.1',
  base: '',
  states: [] as Array<{ status: string; version?: string; progress?: number; message?: string }>,
  current: undefined as unknown,
  quit: vi.fn<() => void>(),
  spawn: vi.fn<(...args: unknown[]) => { unref: () => void }>(() => ({ unref: () => undefined })),
  unpacked: [] as Buffer[]
}))

vi.mock('electron', () => ({
  app: { getVersion: () => h.version, isPackaged: true, on: () => undefined, quit: h.quit },
  net: { fetch: vi.fn<(...args: unknown[]) => unknown>() }
}))
vi.mock('electron-updater', () => ({
  default: {
    get autoUpdater() {
      return h.current
    }
  }
}))
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof ChildProcess>()),
  spawn: h.spawn
}))
vi.mock('../../src/main/env', () => ({
  run: async (_command: string, args: string[]) => {
    h.unpacked.push(fs.readFileSync(args[2]))
    fs.mkdirSync(path.join(args[3], 'Skribly Agent.app'), { recursive: true })
    return { code: 0, stdout: '', stderr: '' }
  }
}))
vi.mock('../../src/main/bus', () => ({
  emit: (_channel: string, state: (typeof h.states)[number]) => void h.states.push({ ...state })
}))
vi.mock('../../src/main/store', () => ({ hasSecret: () => false, setSecret: async () => undefined }))
vi.mock('../../src/main/services/settings', () => ({
  getSettings: () => ({ autoUpdate: false, updateChannel: 'beta' })
}))
vi.mock('../../src/main/services/network', () => ({
  netFetch: (_id: string, url: string, init?: RequestInit) =>
    fetch(url.replace(/^https:\/\/github\.com(?=\/)/, h.base), init),
  networkBlocked: () => false
}))

const OLD = '1.1.0-beta.1'
const NEW = '1.1.0-beta.2'
const HOME = '/skribly/agent/releases'

type Served = Record<string, Buffer>
type FeedKind = 'nsis' | 'appimage' | 'deb' | 'rpm'
type Adapter = NonNullable<ConstructorParameters<typeof Updater.NsisUpdater>[1]>
type FeedUpdater = InstanceType<typeof Updater.NsisUpdater>

class LocalExecutor extends HttpExecutor<http.ClientRequest> {
  createRequest(options: http.RequestOptions, callback: (response: http.IncomingMessage) => void): http.ClientRequest {
    return http.request(options, callback)
  }

  download(url: URL, destination: string, options: DownloadOptions): Promise<string> {
    return options.cancellationToken.createPromise<string>((resolve, reject, onCancel) => {
      const requestOptions = { headers: options.headers ?? undefined }
      configureRequestUrl(url, requestOptions)
      configureRequestOptions(requestOptions)
      this.doDownload(
        requestOptions,
        {
          destination,
          options,
          onCancel,
          callback: (error) => (error ? reject(error) : resolve(destination)),
          responseHandler: null
        },
        0
      )
    })
  }
}

const files = new Map<string, Buffer>()
const requests: Array<{ path: string; authorization?: string }> = []
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
  requests.push({ path: pathname, authorization: req.headers.authorization })
  const body = files.get(pathname)
  if (!body) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'content-length': body.length }).end(body)
})

const sha512 = (body: Buffer): string => createHash('sha512').update(body).digest('base64')

const namesOf = (version: string) => ({
  nsis: `Skribly-Setup-${version}.exe`,
  appimage: `Skribly-${version}-x86_64.AppImage`,
  deb: `Skribly-${version}-amd64.deb`,
  rpm: `Skribly-${version}-x86_64.rpm`,
  macArm: `Skribly-${version}-arm64-mac.zip`,
  macX64: `Skribly-${version}-x64-mac.zip`
})

function publish(version: string, tampered = false): Served {
  const tag = `v${version}`
  const served: Served = {}
  for (const name of Object.values(namesOf(version))) {
    served[name] = Buffer.from(`${name}\n${'skribly '.repeat(40_000)}`)
    const body = tampered ? Buffer.alloc(served[name].length, 0x41) : served[name]
    files.set(`${HOME}/download/${tag}/${name}`, body)
  }
  const entry = (name: string): string =>
    `  - url: ${name}\n    sha512: ${sha512(served[name])}\n    size: ${served[name].length}\n`
  const feed = (list: string[]): Buffer =>
    Buffer.from(
      `version: ${version}\nfiles:\n${list.map(entry).join('')}path: ${list[0]}\nsha512: ${sha512(served[list[0]])}\n` +
        `releaseDate: '2026-12-03T00:00:00.000Z'\n`
    )
  const names = namesOf(version)
  files.set(`${HOME}/download/${tag}/latest.yml`, feed([names.nsis]))
  files.set(`${HOME}/download/${tag}/latest-linux.yml`, feed([names.appimage, names.deb, names.rpm]))
  files.set(`${HOME}/download/${tag}/latest-mac.yml`, feed([names.macArm, names.macX64]))
  return served
}

const atom = (tags: string[]): string =>
  '<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">' +
  tags
    .map(
      (tag) =>
        `<entry><id>tag:github.com,2008:Repository/1/${tag}</id><updated>2026-12-03T00:00:00Z</updated>` +
        `<link rel="alternate" type="text/html" href="https://github.com/skribly/agent/releases/tag/${tag}"/>` +
        `<title>${tag}</title><content type="html">notes</content></entry>`
    )
    .join('') +
  '</feed>'

function release(tampered = false): Served {
  files.clear()
  publish(OLD)
  const served = publish(NEW, tampered)
  files.set(`${HOME}.atom`, Buffer.from(atom([`v${NEW}`, `v${OLD}`])))
  return served
}

const platform = Object.getOwnPropertyDescriptor(process, 'platform') ?? { value: process.platform }
const temporary: string[] = []

async function loadUpdater(as: NodeJS.Platform) {
  Object.defineProperty(process, 'platform', { value: as })
  vi.resetModules()
  return import('../../src/main/services/updater')
}

async function feedUpdater(kind: FeedKind): Promise<{ updater: FeedUpdater; feeds: unknown[] }> {
  const real = await vi.importActual<typeof Updater>('electron-updater')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-local-feed-'))
  temporary.push(dir)
  fs.writeFileSync(
    path.join(dir, 'app-update.yml'),
    'provider: github\nowner: skribly\nrepo: agent\nupdaterCacheDirName: skribly-agent-updater\n'
  )
  const app: Adapter = {
    version: h.version,
    name: 'Skribly Agent',
    isPackaged: true,
    appUpdateConfigPath: path.join(dir, 'app-update.yml'),
    userDataPath: path.join(dir, 'user'),
    baseCachePath: path.join(dir, 'cache'),
    whenReady: () => Promise.resolve(),
    relaunch: () => undefined,
    quit: () => undefined,
    onQuit: () => undefined
  }
  const Kind = {
    nsis: real.NsisUpdater,
    appimage: real.AppImageUpdater,
    deb: real.DebUpdater,
    rpm: real.RpmUpdater
  }[kind]
  const updater = new Kind(null, app) as FeedUpdater
  updater.logger = null
  updater.disableDifferentialDownload = true
  Object.assign(updater, { httpExecutor: new LocalExecutor() })
  const feeds: unknown[] = []
  const setFeedURL = updater.setFeedURL.bind(updater)
  updater.setFeedURL = (options) => {
    feeds.push(options)
    setFeedURL({ ...(options as object), host: new URL(h.base).host, protocol: 'http' } as Parameters<
      typeof setFeedURL
    >[0])
  }
  return { updater, feeds }
}

const last = (): (typeof h.states)[number] | undefined => h.states.at(-1)

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  h.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  for (const dir of temporary) fs.rmSync(dir, { recursive: true, force: true })
})
beforeEach(() => {
  h.version = OLD
  h.states.length = 0
  h.unpacked.length = 0
  h.quit.mockClear()
  h.spawn.mockClear()
  requests.length = 0
  vi.stubEnv('TEST_UPDATER_ARCH', 'x64')
})
afterEach(() => {
  Object.defineProperty(process, 'platform', platform)
  vi.unstubAllEnvs()
  for (const call of h.spawn.mock.calls) {
    const script = String((call[1] as string[])[0])
    fs.rmSync(path.dirname(path.dirname(script)), { recursive: true, force: true })
  }
})

describe('macOS: the app’s own updater against the local feed', () => {
  it('downloads 1.1.0-beta.2, checks its SHA-512 and relaunches into it on restart', async () => {
    const served = release()
    const updater = await loadUpdater('darwin')
    const state: UpdateState = await updater.updateCheck()
    expect(state).toEqual({ status: 'ready', version: NEW })
    expect(h.states.map((s) => s.status)).toContain('downloading')
    expect(h.states.some((s) => s.status === 'downloading' && s.progress === 100)).toBe(true)
    const zip = namesOf(NEW)[process.arch === 'arm64' ? 'macArm' : 'macX64']
    expect(h.unpacked).toEqual([served[zip]])
    expect(requests.map((r) => r.path)).toEqual([
      `${HOME}.atom`,
      `${HOME}/download/v${NEW}/latest-mac.yml`,
      `${HOME}/download/v${NEW}/${zip}`
    ])
    expect(requests.every((r) => r.authorization === undefined)).toBe(true)

    updater.updateInstall()
    expect(h.quit).toHaveBeenCalledTimes(1)
    const script = fs.readFileSync(String((h.spawn.mock.calls[0][1] as string[])[0]), 'utf8')
    expect(script).toContain('/usr/bin/ditto')
    expect(script).toMatch(/\/usr\/bin\/open "/)
  })

  it('says there is nothing new when 1.1.0-beta.2 is installed', async () => {
    release()
    h.version = NEW
    const updater = await loadUpdater('darwin')
    expect(await updater.updateCheck()).toEqual({ status: 'none', version: NEW })
    expect(h.unpacked).toEqual([])
  })

  it('refuses a zip that does not match its SHA-512', async () => {
    release(true)
    const updater = await loadUpdater('darwin')
    const state = await updater.updateCheck()
    expect(state).toMatchObject({ status: 'manual', version: NEW, releaseUrl: expect.stringContaining(`/tag/v${NEW}`) })
    expect(state.message).toMatch(/Suma kontrolna/)
    expect(h.unpacked).toEqual([])
    updater.updateInstall()
    expect(h.quit).not.toHaveBeenCalled()
  })
})

const FEEDS: Array<[FeedKind, NodeJS.Platform, keyof ReturnType<typeof namesOf>, string]> = [
  ['nsis', 'win32', 'nsis', 'latest.yml'],
  ['appimage', 'linux', 'appimage', 'latest-linux.yml'],
  ['deb', 'linux', 'deb', 'latest-linux.yml'],
  ['rpm', 'linux', 'rpm', 'latest-linux.yml']
]

describe.each(FEEDS)('%s on %s: electron-updater against the local feed', (kind, system, file, feed) => {
  beforeEach(() => {
    if (kind === 'appimage') {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-local-feed-'))
      temporary.push(dir)
      fs.writeFileSync(path.join(dir, `Skribly-${OLD}-x86_64.AppImage`), 'installed')
      vi.stubEnv('APPIMAGE', path.join(dir, `Skribly-${OLD}-x86_64.AppImage`))
    }
  })

  it('downloads 1.1.0-beta.2 with its SHA-512 checked and waits for the restart', async () => {
    const served = release()
    const { updater, feeds } = await feedUpdater(kind)
    h.current = updater
    const downloaded = new Promise<string>((resolve) =>
      updater.once('update-downloaded', (info: { downloadedFile: string }) => resolve(info.downloadedFile))
    )
    const app = await loadUpdater(system)
    await app.initUpdater()
    expect(feeds).toEqual([{ provider: 'github', owner: 'skribly', repo: 'agent', releaseType: 'release' }])
    expect(updater.allowPrerelease).toBe(true)

    await app.updateCheck()
    await vi.waitFor(() => expect(last()?.status).toBe('ready'), { timeout: 15_000 })
    expect(last()).toEqual({ status: 'ready', version: NEW })
    expect(h.states.map((s) => s.status)).toEqual(expect.arrayContaining(['checking', 'downloading', 'ready']))
    const name = namesOf(NEW)[file]
    expect(fs.readFileSync(await downloaded)).toEqual(served[name])
    expect(requests.map((r) => r.path)).toEqual(
      expect.arrayContaining([`${HOME}.atom`, `${HOME}/download/v${NEW}/${feed}`, `${HOME}/download/v${NEW}/${name}`])
    )
    expect(requests.every((r) => r.authorization === undefined)).toBe(true)

    const install = vi.spyOn(updater, 'quitAndInstall').mockImplementation(() => undefined)
    app.updateInstall()
    expect(install).toHaveBeenCalledTimes(1)
  })

  it('says there is nothing new when 1.1.0-beta.2 is installed', async () => {
    release()
    h.version = NEW
    const { updater } = await feedUpdater(kind)
    h.current = updater
    const app = await loadUpdater(system)
    await app.initUpdater()
    expect(await app.updateCheck()).toEqual({ status: 'none', version: NEW })
  })

  it('refuses a download that does not match its SHA-512', async () => {
    release(true)
    const { updater } = await feedUpdater(kind)
    h.current = updater
    const app = await loadUpdater(system)
    await app.initUpdater()
    await app.updateCheck()
    await vi.waitFor(() => expect(last()?.status).toBe('manual'), { timeout: 15_000 })
    expect(last()?.message).toMatch(/sha512 checksum mismatch/)
    const install = vi.spyOn(updater, 'quitAndInstall').mockImplementation(() => undefined)
    app.updateInstall()
    expect(install).not.toHaveBeenCalled()
  })
})
