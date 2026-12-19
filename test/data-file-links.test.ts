/*
 * Files the app writes in its own data folders and symbolic links: the network ledger (append and rewrite), the
 * Tracker session toggle store, the hook endpoint file, the `skribly` command shim and the temporary files of the
 * extension migration and the fork list. A link planted at one of these names is replaced or refused, never written
 * through, so nothing outside those folders is overwritten.
 */
import fs from 'node:fs'
import os from 'node:os'
import type * as OsModule from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFileToggleStore } from '../src/main/services/tracker-sessions'
import { appendLedgerEntry, pruneLedger, registerLedgerPath } from '../src/main/services/ledger'
import { migrateExtensionData } from '../src/main/services/extension-migrate'

const h = vi.hoisted(() => ({ packaged: true, home: '' }))
vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return h.packaged
    },
    getAppPath: () => process.cwd(),
    getPath: () => os.tmpdir(),
    exit: () => undefined,
    dock: undefined
  }
}))
vi.mock('node:os', async (orig) => {
  const real = await orig<typeof OsModule>()
  const homedir = () => h.home || real.homedir()
  return { ...real, default: { ...real, homedir }, homedir }
})

const dirs: string[] = []
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'data-links-'))
  dirs.push(dir)
  return dir
}
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

function outsideFile(content = 'keep\n'): string {
  const file = path.join(temp(), 'outside.txt')
  fs.writeFileSync(file, content)
  return file
}

describe('data files and links', () => {
  it('appends ledger entries without following a linked ledger file', () => {
    const dir = temp()
    const file = path.join(dir, 'network-ledger.jsonl')
    registerLedgerPath(() => file)
    appendLedgerEntry({
      id: '1',
      host: 'example.test',
      blocked: false,
      first: Date.now(),
      last: Date.now(),
      bytesOut: 0,
      bytesIn: 0
    })
    expect(fs.readFileSync(file, 'utf8')).toContain('example.test')
    const outside = outsideFile()
    fs.rmSync(file)
    fs.symlinkSync(outside, file)
    appendLedgerEntry({
      id: '2',
      host: 'second.test',
      blocked: false,
      first: Date.now(),
      last: Date.now(),
      bytesOut: 0,
      bytesIn: 0
    })
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
  })

  it('rewrites the pruned ledger without following a linked ledger file', () => {
    const dir = temp()
    const file = path.join(dir, 'network-ledger.jsonl')
    registerLedgerPath(() => file)
    const outside = outsideFile(
      `${JSON.stringify({ id: '0', host: 'old.test', blocked: false, first: 0, last: 0, bytesOut: 0, bytesIn: 0 })}\n`
    )
    fs.symlinkSync(outside, file)
    pruneLedger()
    expect(fs.readFileSync(outside, 'utf8')).toContain('old.test')
    expect(fs.lstatSync(file).isSymbolicLink()).toBe(false)
  })

  it('writes the Tracker session toggles without following a link', () => {
    const dir = temp()
    const file = path.join(dir, 'toggle.json')
    const store = createFileToggleStore(file)
    store.write(['a'])
    expect(store.read()).toEqual(['a'])
    const outside = outsideFile()
    fs.rmSync(file)
    fs.symlinkSync(outside, file)
    store.write(['b'])
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
    expect(store.read()).toEqual(['b'])
  })

  it('refreshes the command shim without following a link', async () => {
    if (process.platform === 'win32') return
    h.home = temp()
    const { installCli, refreshUserShim, userShimPath } = await import('../src/main/services/cli-shim')
    installCli()
    const file = userShimPath()
    expect(file).toBe(userShimPath())
    const outside = outsideFile(fs.readFileSync(file, 'utf8').replace('exec', 'exec env'))
    fs.rmSync(file)
    fs.symlinkSync(outside, file)
    const before = fs.readFileSync(outside, 'utf8')
    refreshUserShim()
    expect(fs.readFileSync(outside, 'utf8')).toBe(before)
  })

  it('starts the hook endpoint without writing endpoint.json through a link', async () => {
    const root = temp()
    const hooks = await import('../src/main/services/agent-hooks')
    const g = {
      home: root,
      env: {},
      dataDir: path.join(root, 'data'),
      hooksSource: path.join(process.cwd(), 'resources'),
      now: () => new Date(),
      nodeAvailable: () => true
    }
    fs.mkdirSync(hooks.hooksFolder(g), { recursive: true })
    const outside = outsideFile()
    fs.symlinkSync(outside, path.join(hooks.hooksFolder(g), 'endpoint.json'))
    await hooks.startHookEndpoint(g, () => undefined)
    await hooks.stopHookEndpoint()
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
  })

  it('migrates extension files without writing through a planted temporary link', () => {
    const root = temp()
    const extensions = path.join(root, 'extensions')
    const repos = path.join(root, 'repos')
    fs.mkdirSync(extensions)
    fs.mkdirSync(repos)
    const file = path.join(extensions, 'plugin-grants.json')
    fs.writeFileSync(
      file,
      JSON.stringify({
        alpha: { enabled: true, granted: [], digest: 'a'.repeat(64), changedAt: '2026-12-01T00:00:00.000Z' }
      })
    )
    const outside = outsideFile()
    fs.symlinkSync(outside, `${file}.migrate-${process.pid}.tmp`)
    migrateExtensionData({ extensions, repos })
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
  })
})
