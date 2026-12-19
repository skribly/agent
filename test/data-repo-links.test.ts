/*
 * More files the app writes, and symbolic links: the `info/attributes` and `info/exclude` files of a plugin's history
 * repository, the backups an import writes before it replaces something, and the screenshots and attachments saved
 * through IPC. A link planted at one of these names is replaced by a new file, never written through.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as CryptoModule from 'node:crypto'
import type { BrokerRun } from '../src/main/plugin-host/broker'
import { createPluginGit } from '../src/main/services/plugin-git'
import { applyArchive, buildArchive } from '../src/main/services/transfer/archive'
import { makeEnv, tmp as transferTmp } from './transfer/helpers'

const ids = vi.hoisted(() => ({ next: '' }))
const handlers = vi.hoisted(() => new Map<string, (...args: unknown[]) => unknown>())
vi.mock('node:crypto', async (orig) => {
  const real = await orig<typeof CryptoModule>()
  const uuid = () => (ids.next || real.randomUUID()) as ReturnType<typeof real.randomUUID>
  return { ...real, default: { ...real, randomUUID: uuid }, randomUUID: uuid }
})
vi.mock('electron-updater', () => ({
  default: { autoUpdater: { on: () => undefined, setFeedURL: () => undefined, checkForUpdates: async () => undefined } }
}))
vi.mock('electron', async () => {
  const stub = await import('./helpers/electron')
  return {
    ...stub,
    default: { ...stub, app: { ...stub.app, getVersion: () => '0.0.0-test' } },
    app: { ...stub.app, getVersion: () => '0.0.0-test' },
    ipcMain: {
      handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn),
      on: () => undefined
    }
  }
})

const FIXTURE = path.join(__dirname, 'fixtures', 'plugins', 'sprint-panel')
const dirs: string[] = []
const temp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'repo-links-')))
  dirs.push(dir)
  return dir
}
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

function outsideFile(content = 'keep\n'): string {
  const file = path.join(temp(), 'outside.txt')
  fs.writeFileSync(file, content)
  return file
}

const realRun: BrokerRun = async (program, args, options) => {
  const result = spawnSync(program, args, { cwd: options.cwd, env: options.env, encoding: 'utf8' })
  return { code: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

describe('plugin history, import backups, screenshots and links', () => {
  it('writes the plugin repository attributes and excludes without following links', async () => {
    const tmp = temp()
    const folder = path.join(tmp, 'extensions', 'sprint-panel')
    fs.cpSync(FIXTURE, folder, { recursive: true })
    fs.rmSync(path.join(folder, '.git'), { recursive: true, force: true })
    const repos = path.join(tmp, 'plugin-repos')
    const git = createPluginGit(realRun, repos)
    await git.stage(folder)
    const info = path.join(repos, 'sprint-panel.git', 'info')
    expect(fs.existsSync(path.join(info, 'attributes'))).toBe(true)
    const outsideAttributes = outsideFile()
    const outsideExclude = outsideFile()
    fs.rmSync(path.join(info, 'attributes'))
    fs.rmSync(path.join(info, 'exclude'))
    fs.symlinkSync(outsideAttributes, path.join(info, 'attributes'))
    fs.symlinkSync(outsideExclude, path.join(info, 'exclude'))
    fs.appendFileSync(path.join(folder, 'README-more.md'), 'more\n')
    await git.stage(folder)
    expect(fs.readFileSync(outsideAttributes, 'utf8')).toBe('keep\n')
    expect(fs.readFileSync(outsideExclude, 'utf8')).toBe('keep\n')
  })

  it('writes import backups without following a link at the backup name', () => {
    const src = transferTmp('src-data')
    const source = makeEnv(src)
    source.settings.fontSize = 18
    const file = path.join(transferTmp('archive'), 'a.zip')
    fs.writeFileSync(file, buildArchive(source, ['settings']).data)
    const env = makeEnv(transferTmp('dst-data'))
    const backups = path.join(env.dir, 'backups')
    const dir = path.join(backups, 'import-2026-11-11T10-00-00-000Z')
    fs.mkdirSync(dir, { recursive: true })
    const outside = outsideFile()
    fs.symlinkSync(outside, path.join(dir, 'settings-1.json'))
    const done = applyArchive(env, { file, take: ['settings:fontSize'], choices: { 'settings:fontSize': 'take' } })
    expect(done.backup).toBe(dir)
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
    expect(fs.lstatSync(path.join(dir, 'settings-1.json')).isSymbolicLink()).toBe(false)
  })

  it('saves screenshots and attachments without following a link at their name', async () => {
    const data = temp()
    process.env.SKRIBLY_DATA_DIR = data
    const { registerIpc } = await import('../src/main/ipc')
    registerIpc('app://skribly')
    const invoke = handlers.get('skribly:invoke')
    expect(invoke).toBeDefined()
    const call = (method: string, args: unknown[]) =>
      invoke?.({ senderFrame: { url: 'app://skribly/' } }, method, args) as Promise<string>
    const shots = path.join(data, 'shots')
    fs.mkdirSync(shots, { recursive: true })
    const stamp = new Date('2026-12-14T10:00:00.000Z').toISOString().replace(/[:.]/g, '-')
    const outsideShot = outsideFile()
    fs.symlinkSync(outsideShot, path.join(shots, `podglad-${stamp}.png`))
    const attachments = path.join(data, 'attachments')
    fs.mkdirSync(attachments, { recursive: true })
    const outsideAttachment = outsideFile()
    fs.symlinkSync(outsideAttachment, path.join(attachments, 'deadbeef-note.txt'))
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T10:00:00.000Z'))
    ids.next = 'deadbeef-0000-0000-0000-000000000000'
    try {
      await call('shotSave', [undefined, `data:image/png;base64,${Buffer.from('png').toString('base64')}`])
      await call('attachmentSave', ['note.txt', Buffer.from('note').toString('base64')])
    } finally {
      ids.next = ''
      vi.useRealTimers()
      delete process.env.SKRIBLY_DATA_DIR
    }
    expect(fs.readFileSync(outsideShot, 'utf8')).toBe('keep\n')
    expect(fs.readFileSync(outsideAttachment, 'utf8')).toBe('keep\n')
  })
})
