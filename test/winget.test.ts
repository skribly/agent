/*
 * Tests of scripts/winget.mjs, which writes the winget manifests of a release: three files of one version in the
 * folder layout of microsoft/winget-pkgs, the x64 and arm64 installers for the user and the machine with the hashes of
 * SHA256SUMS.txt, and a stop on a prerelease or a missing hash, so a manifest never names a file it cannot prove.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { hashOf, manifests, writeManifests } from '../scripts/winget.mjs'

const require = createRequire(import.meta.url)
const yaml = require('js-yaml') as { load(text: string, options?: object): unknown; JSON_SCHEMA: object }

const X64 = 'a1'.repeat(32)
const ARM = 'b2'.repeat(32)
const SUMS = `${X64}  Skribly-Setup-1.4.0-x64.exe\n${ARM}  Skribly-Setup-1.4.0-arm64.exe\n${ARM}  Skribly-Setup.exe\n`

interface Installer {
  Architecture: string
  Scope: string
  InstallerUrl: string
  InstallerSha256: string
  InstallerSwitches: { Custom: string }
}

const url = (arch: string) =>
  `https://github.com/skribly/agent/releases/download/v1.4.0/Skribly-Setup-1.4.0-${arch}.exe`

describe('the winget manifests', () => {
  const files = manifests('1.4.0', SUMS, '2027-01-01')
  const parsed = Object.values(files).map(
    (text) => yaml.load(text, { schema: yaml.JSON_SCHEMA }) as Record<string, unknown>
  )

  it('are three files of one package, version and schema', () => {
    expect(Object.keys(files)).toEqual([
      'Skribly.Agent.yaml',
      'Skribly.Agent.installer.yaml',
      'Skribly.Agent.locale.en-US.yaml'
    ])
    expect(parsed.map((m) => m.ManifestType)).toEqual(['version', 'installer', 'defaultLocale'])
    for (const m of parsed)
      expect(m).toMatchObject({
        PackageIdentifier: 'Skribly.Agent',
        PackageVersion: '1.4.0',
        ManifestVersion: '1.28.0'
      })
    for (const text of Object.values(files))
      expect(text).toMatch(/^# yaml-language-server: \$schema=https:\/\/aka\.ms\/winget-manifest\./)
  })

  it('name the installer of each architecture for the user and the machine with its own hash', () => {
    const installers = parsed[1].Installers as Installer[]
    expect(
      installers.map((i) => [
        i.Architecture,
        i.Scope,
        i.InstallerSwitches.Custom,
        i.InstallerUrl,
        i.InstallerSha256.toLowerCase()
      ])
    ).toEqual([
      ['x64', 'user', '/currentuser', url('x64'), X64],
      ['x64', 'machine', '/allusers', url('x64'), X64],
      ['arm64', 'user', '/currentuser', url('arm64'), ARM],
      ['arm64', 'machine', '/allusers', url('arm64'), ARM]
    ])
  })

  it('name the entry the installer writes to the list of installed apps', () => {
    const config = yaml.load(fs.readFileSync('electron-builder.yml', 'utf8')) as { nsis: { guid: string } }
    expect(parsed[1].ProductCode).toBe(config.nsis.guid)
    expect(parsed[1].AppsAndFeaturesEntries).toEqual([
      { DisplayName: 'Skribly Agent 1.4.0', Publisher: 'Dawid Olko', ProductCode: config.nsis.guid }
    ])
  })

  it('stop on a prerelease, a missing hash and a wrong date', () => {
    expect(() => manifests('1.5.0-beta.1', SUMS, '2027-01-01')).toThrow('not a full release version')
    expect(() => manifests('1.4.1', SUMS, '2027-01-01')).toThrow('no SHA-256 of Skribly-Setup-1.4.1-x64.exe')
    expect(() => manifests('1.4.0', SUMS, 'undefined')).toThrow('not a date')
    expect(() => hashOf('<html>', 'Skribly-Setup.exe')).toThrow('no SHA-256')
  })

  it('are written in the folder layout of microsoft/winget-pkgs', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'winget-'))
    try {
      const dir = writeManifests(out, '1.4.0', files)
      expect(path.relative(out, dir).split(path.sep)).toEqual(['manifests', 's', 'Skribly', 'Agent', '1.4.0'])
      expect(fs.readdirSync(dir).toSorted()).toEqual(Object.keys(files).toSorted())
    } finally {
      fs.rmSync(out, { recursive: true, force: true })
    }
  })
})
