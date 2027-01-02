/*
 * Tests of build/store/, the Microsoft Store package: its configuration adds only the appx part to electron-builder.yml,
 * so the release targets stay as they are; the manifest turns the virtual AppData and registry off, so agents the app
 * installs are visible outside the package, and carries the link schemes of electron-builder.yml; every tile of
 * build/appx is there.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8')
const yaml = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown }

describe('the Microsoft Store package', () => {
  const manifest = read('build/store/appxmanifest.xml')
  const release = yaml.load(read('electron-builder.yml')) as {
    protocols: { schemes: string[] }[]
    win: { target: { target: string }[] }
  }

  it('keeps its configuration apart from the release', () => {
    const store = yaml.load(read('build/store/electron-builder.yml')) as Record<string, unknown>
    expect(Object.keys(store)).toEqual(['extends', 'appx'])
    expect(release).not.toHaveProperty('appx')
    expect(release.win.target.map((t) => t.target)).toEqual(['nsis', 'portable'])
  })

  it('writes to the real AppData and registry', () => {
    expect(manifest).toContain('<desktop6:RegistryWriteVirtualization>disabled<')
    expect(manifest).toContain('<desktop6:FileSystemWriteVirtualization>disabled<')
    expect(manifest).toContain('<rescap:Capability Name="unvirtualizedResources" />')
  })

  it('opens the same links as the installed app', () => {
    const schemes = [...manifest.matchAll(/<uap:Protocol Name="(\w+)">/g)].map((m) => m[1])
    expect(schemes).toEqual(release.protocols.flatMap((p) => p.schemes))
  })

  it('has its tiles', () => {
    expect(fs.readdirSync(path.join(ROOT, 'build/appx')).toSorted()).toEqual([
      'Square150x150Logo.png',
      'Square44x44Logo.png',
      'StoreLogo.png',
      'Wide310x150Logo.png'
    ])
  })
})
