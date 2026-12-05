/*
 * Tests application profile migration and Electron application naming.
 * The tests verify legacy data paths and the name used before and after readiness.
 *
 * Changing productName must not cut an existing install off from its data or from the token encryption key.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-profile-'))
const legacy = path.join(appData, 'Skryba Agent Workflow')
const calls: string[] = []
const switches = new Set<string>()
let ready: () => void = () => undefined

vi.mock('electron', () => ({
  app: {
    getPath: () => appData,
    getName: () => 'Skribly Agent',
    setName: (name: string) => calls.push(`name:${name}`),
    setPath: (key: string, value: string) => calls.push(`path:${key}:${value}`),
    whenReady: () => new Promise<void>((resolve) => (ready = resolve)),
    commandLine: { hasSwitch: (name: string) => switches.has(name) }
  },
  Menu: {
    getApplicationMenu: () => null,
    setApplicationMenu: vi.fn<(...args: unknown[]) => unknown>(),
    buildFromTemplate: vi.fn<(...args: unknown[]) => unknown>()
  }
}))

describe('profil aplikacji', () => {
  beforeEach(() => {
    vi.resetModules()
    calls.length = 0
    switches.clear()
    vi.unstubAllEnvs()
    fs.rmSync(legacy, { recursive: true, force: true })
  })
  afterEach(() => fs.rmSync(legacy, { recursive: true, force: true }))

  it('nowa instalacja niczego nie przypina', async () => {
    await import('../src/main/profile')
    expect(calls).toEqual([])
  })

  it('istniejąca instalacja zostaje przy starym katalogu i nazwie do `ready`, potem wraca nowa nazwa', async () => {
    fs.mkdirSync(legacy)
    await import('../src/main/profile')
    expect(calls).toEqual(['name:Skryba Agent Workflow', `path:userData:${legacy}`])
    ready()
    await vi.waitFor(() => expect(calls.at(-1)).toBe('name:Skribly Agent'))
  })

  it('a start with its own data folder never takes the old one', async () => {
    fs.mkdirSync(legacy)
    switches.add('user-data-dir')
    const withSwitch = await import('../src/main/profile')
    expect(withSwitch.usesLegacyProfile).toBe(false)
    vi.resetModules()
    switches.clear()
    vi.stubEnv('SKRIBLY_DATA_DIR', path.join(appData, 'own'))
    const withEnv = await import('../src/main/profile')
    expect(withEnv.usesLegacyProfile).toBe(false)
    expect(calls).toEqual([])
  })
})
