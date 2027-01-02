/*
 * Tests of the update feed: every system reads the GitHub Releases of the public repository
 * skribly/agent with no token. Windows and Linux get a fixed public electron-updater feed that allows prereleases
 * only on the beta channel, macOS fetches latest-mac.yml and the zip from the latest-release download links (stable)
 * or from the newest tag of the releases Atom feed (beta) without an Authorization header, a token saved for the
 * former private feed is deleted, the feed equals the publish block of electron-builder.yml and the release table of
 * scripts/release.mjs, electron-builder writes latest*.yml for prereleases too, and the macOS install script removes
 * its own download folder and nothing else. The portable build of Windows downloads and installs nothing: it names the
 * new version with the command of Scoop, or with the page of the release when Scoop does not keep the copy. A failed
 * check is an error, a failed download names the version and its page, and a downloaded version stays ready.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type * as ChildProcess from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '..')

const h = vi.hoisted(() => ({
  setFeedURL: vi.fn<(options: Record<string, unknown>) => void>(),
  netFetch: vi.fn<(id: string, url: string, init?: RequestInit) => Promise<Response>>(),
  spawn: vi.fn<(...args: unknown[]) => { unref: () => void }>(() => ({ unref: () => undefined })),
  secrets: new Map<string, string>(),
  updater: { allowPrerelease: false } as {
    allowPrerelease: boolean
    autoDownload?: boolean
    autoInstallOnAppQuit?: boolean
  },
  heard: new Map<string, (info: { version: string } | Error) => void>(),
  emitted: vi.fn<(name: string, payload: Record<string, unknown>) => void>(),
  settings: { autoUpdate: false, updateChannel: 'stable' } as { autoUpdate: boolean; updateChannel: string }
}))

vi.mock('electron', () => ({
  app: { getVersion: () => '1.0.0', isPackaged: false, on: () => undefined },
  net: { fetch: vi.fn<(...args: unknown[]) => unknown>() }
}))
vi.mock('electron-updater', () => ({
  default: {
    autoUpdater: Object.assign(h.updater, {
      setFeedURL: h.setFeedURL,
      on: (name: string, listener: (info: { version: string } | Error) => void) => void h.heard.set(name, listener),
      checkForUpdates: async () => undefined
    })
  }
}))
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof ChildProcess>()),
  spawn: h.spawn
}))
vi.mock('../src/main/env', () => ({ run: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/bus', () => ({ emit: h.emitted }))
vi.mock('../src/main/store', () => ({
  hasSecret: (key: string) => h.secrets.has(key),
  setSecret: async (key: string, value: string | undefined) => {
    if (value) h.secrets.set(key, value)
    else h.secrets.delete(key)
  }
}))
vi.mock('../src/main/services/settings', () => ({ getSettings: () => h.settings }))
vi.mock('../src/main/services/network', () => ({ netFetch: h.netFetch, networkBlocked: () => false }))

const platform = Object.getOwnPropertyDescriptor(process, 'platform') ?? { value: process.platform }

async function loadUpdater(as: NodeJS.Platform) {
  Object.defineProperty(process, 'platform', { value: as })
  vi.resetModules()
  return import('../src/main/services/updater')
}

beforeEach(() => {
  h.setFeedURL.mockClear()
  h.netFetch.mockReset()
  h.spawn.mockClear()
  h.secrets.clear()
  h.updater.allowPrerelease = false
  h.settings.updateChannel = 'stable'
  h.heard.clear()
  h.emitted.mockClear()
})
afterEach(() => {
  vi.unstubAllEnvs()
  Object.defineProperty(process, 'platform', platform)
})

const headersOf = (init?: RequestInit): Record<string, string> => Object.fromEntries(new Headers(init?.headers))

describe('the update feed', () => {
  it.each([
    ['win32', 'stable', false],
    ['linux', 'stable', false],
    ['win32', 'beta', true],
    ['linux', 'beta', true]
  ] as const)('%s on the %s channel reads skribly/agent with no token', async (system, channel, prerelease) => {
    h.settings.updateChannel = channel
    const { initUpdater } = await loadUpdater(system)
    await initUpdater()
    expect(h.setFeedURL).toHaveBeenCalledTimes(1)
    expect(h.setFeedURL.mock.calls[0][0]).toEqual({
      provider: 'github',
      owner: 'skribly',
      repo: 'agent',
      releaseType: 'release'
    })
    expect(h.updater.allowPrerelease).toBe(prerelease)
  })

  it('macOS on the beta channel reads the newest tag of the releases feed, prereleases included', async () => {
    const { fetchRelease, download } = await import('../src/main/services/mac-updater')
    const atom = [
      '<entry><link rel="alternate" href="https://github.com/skribly/agent/releases/tag/v1.1.0"/></entry>',
      '<entry><link rel="alternate" href="https://github.com/skribly/agent/releases/tag/v1.2.0-beta.1"/></entry>',
      '<entry><link rel="alternate" href="https://github.com/skribly/agent/releases/tag/v1.2.0-beta.0"/></entry>'
    ].join('')
    h.netFetch.mockResolvedValueOnce(new Response(atom))
    h.netFetch.mockResolvedValueOnce(
      new Response('version: 1.2.0-beta.1\nfiles:\n  - url: Skribly-1.2.0-beta.1-arm64-mac.zip\n    sha512: AAA==\n')
    )
    const release = await fetchRelease('beta')
    expect(h.netFetch.mock.calls[0][1]).toBe('https://github.com/skribly/agent/releases.atom')
    expect(h.netFetch.mock.calls[1][1]).toBe(
      'https://github.com/skribly/agent/releases/download/v1.2.0-beta.1/latest-mac.yml'
    )
    for (const call of h.netFetch.mock.calls) expect(headersOf(call[2])).not.toHaveProperty('authorization')
    if (!release) throw new Error('latest-mac.yml was not read')
    expect(release.version).toBe('1.2.0-beta.1')
    h.netFetch.mockResolvedValueOnce(new Response('abc'))
    await expect(download(release, () => undefined)).rejects.toThrow('Suma kontrolna')
    expect(h.netFetch.mock.calls[2][1]).toMatch(
      /^https:\/\/github\.com\/skribly\/agent\/releases\/download\/v1\.2\.0-beta\.1\/Skribly-1\.2\.0-beta\.1-arm64-mac\.zip$/
    )
  })

  it('lets electron-builder write latest*.yml for a prerelease too', () => {
    const yml = fs.readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8')
    expect(yml).toMatch(/^detectUpdateChannel: false$/m)
    expect(yml).toMatch(/^appId: pl\.dawidolko\.skribly\.agent$/m)
    expect(yml).toMatch(/^ {2}guid: de8dae7b-e5f6-5ff2-9ebf-760826cad94d$/m)
  })

  it('macOS fetches latest-mac.yml and the zip from the public home without an Authorization header', async () => {
    const { fetchRelease, download } = await import('../src/main/services/mac-updater')
    h.netFetch.mockResolvedValueOnce(
      new Response('version: 9.9.9\nfiles:\n  - url: Skribly-9.9.9-arm64-mac.zip\n    sha512: AAA==\n    size: 3\n')
    )
    const release = await fetchRelease()
    expect(h.netFetch.mock.calls[0][1]).toBe('https://github.com/skribly/agent/releases/latest/download/latest-mac.yml')
    expect(headersOf(h.netFetch.mock.calls[0][2])).not.toHaveProperty('authorization')
    if (!release) throw new Error('latest-mac.yml was not read')

    h.netFetch.mockResolvedValueOnce(new Response('abc'))
    await expect(download(release, () => undefined)).rejects.toThrow('Suma kontrolna')
    expect(h.netFetch.mock.calls[1][1]).toMatch(
      /^https:\/\/github\.com\/skribly\/agent\/releases\/latest\/download\/Skribly-9\.9\.9-(arm64|x64)-mac\.zip$/
    )
    expect(headersOf(h.netFetch.mock.calls[1][2])).not.toHaveProperty('authorization')
  })

  it('deletes a token saved for the former private feed and offers no way to save one', async () => {
    h.secrets.set('update-token', 'github_pat_old')
    const updater = await loadUpdater('linux')
    await updater.initUpdater()
    expect(h.secrets.has('update-token')).toBe(false)
    expect(Object.keys(updater)).not.toContain('updateTokenSet')
    const types = fs.readFileSync(path.join(ROOT, 'src/shared/types.ts'), 'utf8')
    expect(types).not.toMatch(/updateToken/)
  })

  it('equals the publish block of electron-builder.yml and the release table', async () => {
    const { PUBLIC_FEED } = await loadUpdater('linux')
    const yml = fs.readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8')
    const block = /^publish:\n((?: {2}.+\n)+)/m.exec(yml)?.[1] ?? ''
    const publish = Object.fromEntries(
      block
        .trim()
        .split('\n')
        .map((l) => l.trim().split(/:\s*/))
    )
    expect(publish).toEqual({ ...PUBLIC_FEED })
    const release = await import('../scripts/release.mjs')
    expect(release.RELEASE_HOME).toBe(`${PUBLIC_FEED.owner}/${PUBLIC_FEED.repo}`)
  })
})

async function hears(version: string, file: string | undefined, as: NodeJS.Platform = 'win32') {
  vi.stubEnv('PORTABLE_EXECUTABLE_FILE', file)
  const updater = await loadUpdater(as)
  await updater.initUpdater()
  h.heard.get('update-available')?.({ version })
  return { updater, said: h.emitted.mock.calls.at(-1)?.[1] }
}

describe('the Microsoft Store package', () => {
  const store = process as { windowsStore?: boolean }
  afterEach(() => {
    delete store.windowsStore
  })

  it('leaves updates to the Store and sets up no feed', async () => {
    store.windowsStore = true
    h.setFeedURL.mockClear()
    const { said } = await hears('1.5.0', undefined)
    expect(said).toMatchObject({ status: 'none', message: 'Tę kopię aktualizuje Microsoft Store.' })
    expect(h.setFeedURL).not.toHaveBeenCalled()
    expect(h.heard.get('update-available')).toBeUndefined()
  })
})

describe('the portable build of Windows', () => {
  const SCOOP = 'C:\\Users\\ada\\scoop\\apps\\skribly-agent\\current\\Skribly-Agent.exe'
  const RELEASE = 'https://github.com/skribly/agent/releases/tag'

  it('says that a new version is out and leaves the download to Scoop', async () => {
    const { updater, said } = await hears('1.4.0', SCOOP)
    expect(h.updater.autoDownload).toBe(false)
    expect(h.updater.autoInstallOnAppQuit).toBe(false)
    expect(updater.isPortable()).toBe(true)
    expect(said).toMatchObject({
      status: 'manual',
      version: '1.4.0',
      command: 'scoop update skribly-agent',
      releaseUrl: `${RELEASE}/v1.4.0`
    })
  })

  it.each([
    ['a file outside Scoop', '1.4.0', 'D:\\tools\\Skribly-Portable-1.3.0-x64.exe'],
    ['a prerelease, which Scoop does not have', '1.5.0-beta.0', SCOOP]
  ])('leads to the page of the release for %s', async (_name, version, file) => {
    const { said } = await hears(version, file)
    expect(said).toMatchObject({ status: 'manual', version, releaseUrl: `${RELEASE}/v${version}` })
    expect(said).not.toHaveProperty('command')
  })

  it.each([
    ['win32', undefined],
    ['linux', SCOOP]
  ] as const)('leaves the installed app of %s as it was', async (as, file) => {
    const { updater, said } = await hears('1.4.0', file, as)
    expect(h.updater.autoDownload).toBe(true)
    expect(h.updater.autoInstallOnAppQuit).toBe(true)
    expect(updater.isPortable()).toBe(false)
    expect(said).toEqual({ status: 'downloading', version: '1.4.0', progress: 0 })
  })
})

describe('an update that fails on Windows', () => {
  it('says so when the check failed and no new version is known', async () => {
    const updater = await loadUpdater('win32')
    await updater.initUpdater()
    h.heard.get('error')?.(new Error('net::ERR_INTERNET_DISCONNECTED'))
    expect(updater.updateState()).toEqual({ status: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' })
  })

  it('leads to the page of the release when only the download failed', async () => {
    const { updater } = await hears('1.4.0', undefined)
    h.heard.get('error')?.(new Error('not signed by the application owner'))
    expect(updater.updateState()).toMatchObject({
      status: 'manual',
      version: '1.4.0',
      releaseUrl: 'https://github.com/skribly/agent/releases/tag/v1.4.0'
    })
    expect(h.emitted.mock.calls.at(-1)?.[1]).toEqual(updater.updateState())
  })

  it('keeps a downloaded version ready when a later check fails', async () => {
    const { updater } = await hears('1.4.0', undefined)
    h.heard.get('update-downloaded')?.({ version: '1.4.0' })
    h.heard.get('checking-for-update')?.({ version: '' })
    h.heard.get('error')?.(new Error('offline'))
    expect(updater.updateState()).toEqual({ status: 'ready', version: '1.4.0' })
  })
})

const spawnArgs = () => h.spawn.mock.calls[0][1] as string[]
const scriptOf = () => fs.readFileSync(String(spawnArgs()[0]), 'utf8')

describe('the macOS install script', () => {
  it('removes its own download folder after replacing the app', async () => {
    const { installOnQuit } = await import('../src/main/services/mac-updater')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-update-'))
    fs.mkdirSync(path.join(dir, 'app', 'Skribly Agent.app'), { recursive: true })
    try {
      installOnQuit(path.join(dir, 'app', 'Skribly Agent.app'), false)
      const script = scriptOf()
      const lines = script.trim().split('\n')
      expect(spawnArgs().at(-1)).toBe(dir)
      expect(lines.at(-1)).toBe('if [ -n "$downloaded" ]; then rm -rf "$downloaded"; fi')
      expect(script.indexOf('/usr/bin/ditto')).toBeLessThan(script.indexOf('rm -rf "$downloaded"'))
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('removes nothing when the new bundle is not in a download folder of its own', async () => {
    const { installOnQuit } = await import('../src/main/services/mac-updater')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'other-'))
    fs.mkdirSync(path.join(dir, 'app', 'Skribly Agent.app'), { recursive: true })
    try {
      installOnQuit(path.join(dir, 'app', 'Skribly Agent.app'), false)
      expect(spawnArgs().at(-1)).toBe('')
      expect(spawnArgs()).not.toContain(dir)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
