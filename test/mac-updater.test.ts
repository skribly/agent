/*
 * This test file verifies macOS updater archive selection and numeric version comparison.
 * It protects update checks and package selection for macOS releases, and runs the install script on throwaway
 * folders whose names carry shell syntax, which must stay names and never run. A download that fails (a wrong checksum, a
 * body that breaks half way) leaves no folder with a part of the zip behind.
 */

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, net: { fetch: vi.fn<(...args: unknown[]) => unknown>() } }))
vi.mock('../src/main/env', () => ({ run: vi.fn<(...args: unknown[]) => unknown>() }))

const electron = await import('electron')
const { INSTALL_SCRIPT, download, installCommand, parseLatestMac, newer } =
  await import('../src/main/services/mac-updater')

const YML = `version: 1.0.9
files:
  - url: Skribly-1.0.9-arm64-mac.zip
    sha512: AAA==
    size: 120
  - url: Skribly-1.0.9-arm64.dmg
    sha512: BBB==
  - url: Skribly-1.0.9-x64-mac.zip
    sha512: CCC==
    size: 130
path: Skribly-1.0.9-arm64-mac.zip
sha512: AAA==
releaseDate: '2026-10-29T19:00:00.000Z'
`

describe('mac-updater', () => {
  it('wybiera zip dla architektury', () => {
    expect(parseLatestMac(YML, 'arm64')).toEqual({
      version: '1.0.9',
      url: 'Skribly-1.0.9-arm64-mac.zip',
      sha512: 'AAA==',
      size: 120
    })
    expect(parseLatestMac(YML, 'x64')?.url).toBe('Skribly-1.0.9-x64-mac.zip')
  })
  it('porównuje wersje liczbowo', () => {
    expect(newer('1.0.10', '1.0.9')).toBe(true)
    expect(newer('1.0.9', '1.0.9')).toBe(false)
    expect(newer('0.1.0', '1.0.7')).toBe(false)
  })
})

describe('the install script after quit', () => {
  it('is fixed text and gets every path as an argument', () => {
    const bundle = path.join(os.tmpdir(), 'skribly-update-abc', 'app', 'Skribly Agent.app')
    const { script, args } = installCommand(bundle, true, '/Applications/Skribly Agent.app', 42)
    expect(script).toBe(path.join(os.tmpdir(), 'skribly-update-abc', 'app', 'install.sh'))
    expect(args).toEqual([
      '42',
      '/Applications/Skribly Agent.app',
      bundle,
      '1',
      path.join(os.tmpdir(), 'skribly-update-abc')
    ])
    expect(INSTALL_SCRIPT).not.toContain('Skribly')
    expect(installCommand('/elsewhere/app/New.app', false, '/x.app', 1).args.slice(3)).toEqual(['0', ''])
  })

  it.skipIf(process.platform !== 'darwin')('replaces the bundle and runs nothing hidden in a folder name', () => {
    const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-install-'))
    const marker = path.join(work, 'ran')
    const target = path.join(work, 'Old $(touch ran).app')
    fs.mkdirSync(target)
    fs.writeFileSync(path.join(target, 'version'), 'old')
    const downloaded = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-update-'))
    const bundle = path.join(downloaded, 'app', 'New"; touch "ran"; ".app')
    fs.mkdirSync(bundle, { recursive: true })
    fs.writeFileSync(path.join(bundle, 'version'), 'new')
    const gone = spawnSync('/usr/bin/true').pid
    const { script, args } = installCommand(bundle, false, target, gone)
    fs.writeFileSync(script, INSTALL_SCRIPT, { mode: 0o755 })
    const result = spawnSync('/bin/sh', [script, ...args], { cwd: work, encoding: 'utf8', timeout: 30_000 })
    expect(result.status).toBe(0)
    expect(fs.readFileSync(path.join(target, 'version'), 'utf8')).toBe('new')
    expect(fs.existsSync(`${target}.old`)).toBe(false)
    expect(fs.existsSync(marker)).toBe(false)
    expect(fs.existsSync(downloaded)).toBe(false)
    fs.rmSync(work, { recursive: true, force: true })
  })
})

const leftovers = () => fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('skribly-update-'))
const respond = (body: BodyInit) =>
  (electron.net.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(body, { status: 200 }))

describe('download', () => {
  it('removes its folder when the checksum does not match', async () => {
    const before = new Set(leftovers())
    respond('not the update')
    await expect(download({ version: '9.9.9', url: 'a.zip', sha512: 'AAA==' }, () => undefined)).rejects.toThrow(
      'Suma kontrolna aktualizacji się nie zgadza'
    )
    expect(leftovers().filter((name) => !before.has(name))).toEqual([])
  })

  it('removes its folder when the body breaks half way, and reports the failure', async () => {
    const before = new Set(leftovers())
    const broken = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('part'))
        controller.error(new Error('connection lost'))
      }
    })
    respond(broken)
    await expect(download({ version: '9.9.9', url: 'a.zip', sha512: 'AAA==' }, () => undefined)).rejects.toThrow(
      'connection lost'
    )
    expect(leftovers().filter((name) => !before.has(name))).toEqual([])
  })

  it('leaves no folder behind in 3000 downloads whose body breaks right after the first bytes', async () => {
    const before = new Set(leftovers())
    const failures: string[] = []
    const attempt = async (left: number): Promise<void> => {
      if (left === 0) return
      respond(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('part'))
            controller.error(new Error('connection lost'))
          }
        })
      )
      const error = await download({ version: '9.9.9', url: 'a.zip', sha512: 'AAA==' }, () => undefined).catch(
        (e: unknown) => e
      )
      if (!(error instanceof Error) || error.message !== 'connection lost') failures.push(String(error))
      return attempt(left - 1)
    }
    await attempt(3000)
    expect(failures).toEqual([])
    expect(leftovers().filter((name) => !before.has(name))).toEqual([])
  })
})
