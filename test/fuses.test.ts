/*
 * Tests the electron-builder afterPack hook build/fuses.mjs and the version pins it relies on.
 *
 * The hook is run on a fake binary that holds only the fuse sentinel and a wire with Electron's defaults, for Linux,
 * Windows and a macOS bundle, and the wire is read back with @electron/fuses: RunAsNode, the inspect arguments and
 * NODE_OPTIONS end disabled, cookie encryption, asar integrity and asar-only loading enabled, every other fuse as it
 * was. The installed Electron's own wire is read (never written) to prove it has room for all six fuses. The hook is
 * named in electron-builder.yml, and package.json pins electron 45.6.2 and @electron/fuses 2.1.3 exactly.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { flipFuses, FuseState, FuseV1Options, getCurrentFuseWire } from '@electron/fuses'
import { afterEach, describe, expect, it } from 'vitest'
import afterPack, { FUSES, fuseConfig, fuseTarget } from '../build/fuses.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'
const ELECTRON_DEFAULTS = '101100011'

let dir = ''
afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true })
  dir = ''
})

function fakeBinary(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const wire = Buffer.from(ELECTRON_DEFAULTS, 'latin1')
  fs.writeFileSync(
    file,
    Buffer.concat([
      Buffer.alloc(64, 7),
      Buffer.from(SENTINEL),
      Buffer.from([1, wire.length]),
      wire,
      Buffer.alloc(64, 7)
    ])
  )
}

const context = (electronPlatformName: string) => ({
  appOutDir: dir,
  electronPlatformName,
  packager: { appInfo: { productFilename: 'Skribly Agent' }, executableName: 'skribly-agent' }
})

const DISABLED = [
  FuseV1Options.RunAsNode,
  FuseV1Options.EnableNodeCliInspectArguments,
  FuseV1Options.EnableNodeOptionsEnvironmentVariable
]
const ENABLED = [
  FuseV1Options.EnableCookieEncryption,
  FuseV1Options.EnableEmbeddedAsarIntegrityValidation,
  FuseV1Options.OnlyLoadAppFromAsar
]

describe('the afterPack fuses hook', () => {
  it('sets exactly the six fuses of the plan', () => {
    for (const fuse of DISABLED) expect(FUSES[fuse]).toBe(false)
    for (const fuse of ENABLED) expect(FUSES[fuse]).toBe(true)
    expect(Object.keys(FUSES)).toHaveLength(6)
  })

  it('finds the binary of each system', () => {
    dir = '/out'
    expect(fuseTarget(context('linux'))).toBe(path.join('/out', 'skribly-agent'))
    expect(fuseTarget(context('win32'))).toBe(path.join('/out', 'Skribly Agent.exe'))
    expect(fuseTarget(context('darwin'))).toBe(path.join('/out', 'Skribly Agent.app'))
    expect(fuseConfig(context('darwin')).resetAdHocDarwinSignature).toBe(true)
    expect(fuseConfig(context('linux')).resetAdHocDarwinSignature).toBe(false)
  })

  it.each([
    ['linux', 'skribly-agent'],
    ['win32', 'Skribly Agent.exe']
  ])('flips the fuses of a %s binary and leaves the others alone', async (system, name) => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-fuses-'))
    const binary = path.join(dir, name)
    fakeBinary(binary)
    await afterPack(context(system))
    const wire = await getCurrentFuseWire(binary)
    for (const fuse of DISABLED) expect(wire[fuse]).toBe(FuseState.DISABLE)
    for (const fuse of ENABLED) expect(wire[fuse]).toBe(FuseState.ENABLE)
    expect(wire[FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]).toBe(FuseState.DISABLE)
    expect(wire[FuseV1Options.GrantFileProtocolExtraPrivileges]).toBe(FuseState.ENABLE)
    expect(wire[FuseV1Options.WasmTrapHandlers]).toBe(FuseState.ENABLE)
  })

  it('reaches the framework binary inside a macOS bundle', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-fuses-'))
    const bundle = fuseTarget(context('darwin'))
    fakeBinary(path.join(bundle, 'Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework'))
    await flipFuses(bundle, { ...fuseConfig(context('darwin')), resetAdHocDarwinSignature: false })
    const wire = await getCurrentFuseWire(bundle)
    for (const fuse of DISABLED) expect(wire[fuse]).toBe(FuseState.DISABLE)
    for (const fuse of ENABLED) expect(wire[fuse]).toBe(FuseState.ENABLE)
  })

  it.skipIf(!fs.existsSync(path.join(ROOT, 'node_modules', 'electron', 'path.txt')))(
    'the installed Electron has a fuse wire with room for all six fuses',
    async () => {
      const electron = createRequire(import.meta.url)('electron') as string
      const wire = await getCurrentFuseWire(electron)
      for (const fuse of [...DISABLED, ...ENABLED]) {
        expect(wire[fuse]).toBeDefined()
        expect(wire[fuse]).not.toBe(FuseState.REMOVED)
      }
    }
  )
})

describe('the pins and the wiring', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

  it('pins electron 45.6.2 and @electron/fuses 2.1.3 exactly', () => {
    expect(pkg.devDependencies.electron).toBe('45.6.2')
    expect(pkg.devDependencies['@electron/fuses']).toBe('2.1.3')
  })

  it('names the hook in electron-builder.yml and keeps node-pty unpacked', () => {
    const yml = fs.readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8')
    expect(yml).toMatch(/^afterPack: build\/fuses\.mjs$/m)
    expect(yml).toMatch(/^asarUnpack:\n {2}- '\*\*\/node_modules\/@lydell\/node-pty\*\/\*\*'$/m)
    expect(yml).not.toMatch(/^asar: false/m)
  })
})
