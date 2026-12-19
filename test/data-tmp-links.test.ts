/*
 * Temporary files of the app data writes (store writeJson, the machine policy, the control file) and planted links: a
 * symbolic link at the predictable temporary name `<file>.<pid>.tmp` is never written through, so nothing outside the
 * data folder is overwritten. Plain writes still replace the file.
 */
import fs from 'node:fs'
import os from 'node:os'
import type * as OsModule from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'data-tmp-'))
const data = path.join(root, 'data')
const home = path.join(root, 'home')
fs.mkdirSync(data, { recursive: true })
fs.mkdirSync(path.join(home, '.skribly'), { recursive: true })

vi.mock('electron', () => ({ app: { getPath: () => data, getVersion: () => '0.0.0' } }))
vi.mock('node:os', async (orig) => {
  const real = await orig<typeof OsModule>()
  return { ...real, default: { ...real, homedir: () => home }, homedir: () => home }
})

const store = await import('../src/main/store')
vi.mock('../src/main/services/settings', () => ({ getSettings: () => ({ controlApi: true, customAgents: [] }) }))
vi.mock('../src/main/services/cli-shim', () => ({
  refreshUserShim: () => undefined,
  cliInstalled: () => false,
  cliScript: () => '',
  userShimPath: () => ''
}))
const policy = await import('../src/main/services/agent-policy')
const control = await import('../src/main/services/control')

afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

function plantedTemp(file: string): string {
  const outside = path.join(root, `outside-${Math.random().toString(36).slice(2)}.txt`)
  fs.writeFileSync(outside, 'keep\n')
  fs.symlinkSync(outside, `${file}.${process.pid}.tmp`)
  return outside
}

describe('temporary files of data writes', () => {
  it('writeJson replaces the file and never writes through a planted temporary link', () => {
    store.writeJson('layout', { a: 1 })
    expect(store.readJson('layout', {})).toEqual({ a: 1 })
    const outside = plantedTemp(path.join(data, 'layout.json'))
    store.writeJson('layout', { a: 2 })
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
    expect(store.readJson('layout', {})).toEqual({ a: 2 })
  })

  it('the machine policy is written without following a planted temporary link', () => {
    const outside = plantedTemp(path.join(data, 'policy.json'))
    policy.writeMachinePolicy({ version: 1, networkOffRequired: true })
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
    expect(fs.existsSync(path.join(data, 'policy.json'))).toBe(true)
  })

  it('the control file is written without following a planted temporary link', async () => {
    const outside = plantedTemp(path.join(home, '.skribly', 'control.json'))
    await control.startControl()
    const written = fs.existsSync(path.join(home, '.skribly', 'control.json'))
    control.stopControl()
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep\n')
    expect(written).toBe(true)
  })
})
