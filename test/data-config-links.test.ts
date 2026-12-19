/*
 * Configuration and state files the app writes, and symbolic links: the temporary files of the integration settings
 * and of the agent guard, the guard files of an extension build, the plan limits recorder files and the window
 * snapshots. A link planted at a predictable temporary name or at one of these files is never written through.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as CryptoModule from 'node:crypto'
import { writeFile as writeIntegrationFile, editJsoncConfig } from '../src/main/services/integrations'
import { writeText } from '../src/main/services/agent-guard'
import { installRecorder, limitsDir, type LimitsEnv } from '../src/main/services/plan-limits'
import { captureWindow, type CaptureDeps } from '../src/main/services/window-capture'
import { createBuildService } from '../src/main/services/extension-build'
import type { BuildRequest } from '@shared/extension-build'

vi.mock('electron', async () => import('./helpers/electron'))
const ids = vi.hoisted(() => ({ next: '' }))
vi.mock('node:crypto', async (orig) => {
  const real = await orig<typeof CryptoModule>()
  const uuid = () => (ids.next || real.randomUUID()) as ReturnType<typeof real.randomUUID>
  return { ...real, default: { ...real, randomUUID: uuid }, randomUUID: uuid }
})
vi.mock('../src/main/services/pty', () => ({ createTerminal: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/agents', () => ({ resolveAgent: vi.fn<() => undefined>(() => undefined) }))

const dirs: string[] = []
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'config-links-'))
  dirs.push(dir)
  return dir
}
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

function outsideFile(content = 'keep\n'): string {
  const file = path.join(temp(), 'outside.txt')
  fs.writeFileSync(file, content)
  return file
}

describe('configuration and state files and links', () => {
  it('writes integration settings without following a planted temporary link', () => {
    const file = path.join(temp(), 'settings.json')
    fs.writeFileSync(file, '{}\n')
    const outside = outsideFile()
    fs.symlinkSync(outside, `${file}.skribly-${process.pid}.tmp`)
    writeIntegrationFile(file, { a: 1 })
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ a: 1 })
  })

  it('edits JSONC settings without following a planted temporary link', () => {
    const file = path.join(temp(), 'settings.json')
    fs.writeFileSync(file, '{ "a": 1 }\n')
    const outside = outsideFile()
    fs.symlinkSync(outside, `${file}.skribly-${process.pid}.tmp`)
    editJsoncConfig(file, 'claude', ['b'], 2)
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ a: 1, b: 2 })
  })

  it('writes agent guard settings without following a planted temporary link', () => {
    const file = path.join(temp(), 'settings.json')
    fs.writeFileSync(file, '{}\n')
    const outside = outsideFile()
    fs.symlinkSync(outside, `${file}.skribly-${process.pid}.tmp`)
    writeText(file, '{ "x": 1 }\n')
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
    expect(fs.readFileSync(file, 'utf8')).toBe('{ "x": 1 }\n')
  })

  it('installs the plan limits recorder without following linked recorder files', () => {
    const root = temp()
    const g: LimitsEnv = {
      home: path.join(root, 'home'),
      env: { CLAUDE_CONFIG_DIR: path.join(root, 'claude') },
      dataDir: path.join(root, 'data'),
      hooksSource: path.join(process.cwd(), 'resources', 'hooks'),
      now: () => new Date(),
      nodeAvailable: () => true
    }
    fs.mkdirSync(limitsDir(g), { recursive: true })
    const outsideChain = outsideFile()
    const outsideLedger = outsideFile()
    fs.symlinkSync(outsideChain, path.join(limitsDir(g), 'chain.json'))
    fs.symlinkSync(outsideLedger, path.join(limitsDir(g), 'recorder.json'))
    installRecorder(g)
    expect(fs.readFileSync(outsideChain, 'utf8')).toBe('keep\n')
    expect(fs.readFileSync(outsideLedger, 'utf8')).toBe('keep\n')
    expect(fs.lstatSync(path.join(limitsDir(g), 'recorder.json')).isSymbolicLink()).toBe(false)
  })

  it('saves a window snapshot without following a link at its name', async () => {
    const root = temp()
    const attachments = path.join(root, 'attachments')
    fs.mkdirSync(attachments)
    const source = {
      id: 'window:1:0',
      name: 'Notes',
      thumbnail: { isEmpty: () => false, toPNG: () => Buffer.from('png') }
    }
    const deps = {
      capturer: { getSources: async () => [source] },
      platform: 'linux',
      attachmentsDir: () => attachments
    } as unknown as CaptureDeps
    const first = await captureWindow(deps, 'window:1:0')
    const name = path.basename(first.files[0])
    const outside = outsideFile()
    fs.rmSync(first.files[0])
    fs.symlinkSync(outside, first.files[0])
    ids.next = `${name.slice(0, 8)}-0000-0000-0000-000000000000`
    try {
      await captureWindow(deps, 'window:1:0')
    } finally {
      ids.next = ''
    }
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
  })

  it('starts an extension build without writing guard files through links', async () => {
    const dir = temp()
    const stateDir = path.join(dir, 'extension-builds')
    const service = createBuildService({
      base: path.join(dir, 'extensions'),
      stateDir,
      template: () => fs.readFileSync(path.join(process.cwd(), 'resources/extension-brief.md'), 'utf8'),
      docs: { sdk: '/sdk', guide: '/guide.md', knowledge: '/k.md', hook: '/hooks/extension-guard.mjs' },
      taken: () => [],
      startTerminal: async () => undefined,
      killTerminal: () => undefined,
      onTerminal: () => () => undefined,
      commit: async () => 'sha1',
      readCost: async () => undefined,
      costKnown: () => true,
      nodeAvailable: () => true,
      sandbox: () => ({ kind: 'bubblewrap' }),
      publish: () => undefined,
      now: () => 1_000_000,
      every: () => () => undefined,
      platform: 'linux'
    } as unknown as Parameters<typeof createBuildService>[0])
    fs.mkdirSync(path.join(stateDir, 'counter'), { recursive: true })
    const outsideRules = outsideFile()
    const outsideSettings = outsideFile()
    fs.symlinkSync(outsideRules, path.join(stateDir, 'counter', 'guard.json'))
    fs.symlinkSync(outsideSettings, path.join(stateDir, 'counter', 'claude-settings.json'))
    const request: BuildRequest = {
      wish: 'A view with a click counter',
      name: 'counter',
      agent: 'claude',
      minutes: 30,
      budget: 2
    }
    await service.start(request)
    expect(fs.readFileSync(outsideRules, 'utf8')).toBe('keep\n')
    expect(fs.readFileSync(outsideSettings, 'utf8')).toBe('keep\n')
  })
})
