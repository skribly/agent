/*
 * Theme downloads from Open VSX: the archive is unpacked under the app's themes folder, and an entry that climbs out
 * with `..`, written with `/` or with `\`, is skipped.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { MarketExtension } from '../src/shared/types'

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-market-'))
vi.mock('electron', () => ({ app: { getPath: () => data } }))
vi.mock('../src/main/store', () => ({
  dataDir: () => data,
  readJson: (_n: string, f: unknown) => f,
  writeJson: () => undefined
}))

let archive = new Uint8Array()
vi.mock('../src/main/services/network', () => ({
  guard: () => undefined,
  netFetch: async () => new Response(archive, { status: 200 })
}))

const { marketInstallTheme } = await import('../src/main/services/themes')

const ext = {
  id: 'acme.theme',
  name: 'theme',
  download: 'https://open-vsx.org/api/acme/theme/1.0.0/file/acme.theme-1.0.0.vsix'
} as MarketExtension

afterAll(() => fs.rmSync(data, { recursive: true, force: true }))

describe('marketInstallTheme', () => {
  it('unpacks the theme files under the themes folder', async () => {
    archive = zipSync({
      'extension/package.json': strToU8('{"name":"theme"}'),
      'extension/themes/dark.json': strToU8('{}')
    })
    await marketInstallTheme(ext)
    const target = path.join(data, 'themes', 'acme.theme', 'extension')
    expect(fs.readFileSync(path.join(target, 'package.json'), 'utf8')).toBe('{"name":"theme"}')
    expect(fs.existsSync(path.join(target, 'themes', 'dark.json'))).toBe(true)
  })

  it('skips entries that climb out with .. or with backslashes', async () => {
    archive = zipSync({
      'extension/package.json': strToU8('{}'),
      'extension/../../slash.json': strToU8('slash'),
      'extension/..\\..\\backslash.json': strToU8('backslash')
    })
    await marketInstallTheme(ext)
    const themes = path.join(data, 'themes')
    expect(fs.existsSync(path.join(themes, 'slash.json'))).toBe(false)
    expect(fs.existsSync(path.join(themes, 'backslash.json'))).toBe(false)
    expect(fs.existsSync(path.join(data, 'slash.json'))).toBe(false)
    expect(fs.existsSync(path.join(data, 'backslash.json'))).toBe(false)
    const written = fs.readdirSync(path.join(themes, 'acme.theme', 'extension'))
    expect(written.some((name) => name.includes('slash') || name.includes('backslash'))).toBe(false)
  })
})
