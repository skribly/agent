/*
 * Tests of scripts/win-signed.mjs, which puts SignPath-signed Windows installers back into release/: latest.yml gets
 * the new SHA-512 and size of every signed file, the top-level sha512 follows the file named by path, unsigned
 * entries keep their lines, the .blockmap is built again and matches the signed bytes, and a signed file that the
 * release does not hold stops the run.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { applySigned, updateFeed } from '../scripts/win-signed.mjs'

const FEED = `version: 1.1.0
files:
  - url: Skribly-Setup-1.1.0.exe
    sha512: OLD-UNIVERSAL
    size: 100
  - url: Skribly-Setup-1.1.0-x64.exe
    sha512: OLD-X64
    size: 50
path: Skribly-Setup-1.1.0.exe
sha512: OLD-UNIVERSAL
releaseDate: '2026-12-05T20:38:01.867Z'
`

describe('updateFeed', () => {
  it('rewrites the hashes and sizes of the signed files only', () => {
    const out = updateFeed(FEED, { 'Skribly-Setup-1.1.0.exe': { sha512: 'NEW-UNIVERSAL', size: 120 } })
    expect(out).toContain('  - url: Skribly-Setup-1.1.0.exe\n    sha512: NEW-UNIVERSAL\n    size: 120\n')
    expect(out).toContain('  - url: Skribly-Setup-1.1.0-x64.exe\n    sha512: OLD-X64\n    size: 50\n')
    expect(out).toContain('path: Skribly-Setup-1.1.0.exe\nsha512: NEW-UNIVERSAL\n')
    expect(out).toContain("releaseDate: '2026-12-05T20:38:01.867Z'")
  })
})

describe('applySigned', () => {
  it('copies the signed files, rebuilds the blockmap and updates latest.yml', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'win-signed-'))
    const signed = path.join(root, 'signed')
    const release = path.join(root, 'release')
    fs.mkdirSync(signed)
    fs.mkdirSync(release)
    fs.writeFileSync(path.join(release, 'Skribly-Setup-1.1.0.exe'), Buffer.alloc(70_000, 1))
    fs.writeFileSync(path.join(release, 'Skribly-Setup-1.1.0.exe.blockmap'), 'old')
    fs.writeFileSync(path.join(release, 'Skribly-Setup-1.1.0-x64.exe'), Buffer.alloc(10, 2))
    fs.writeFileSync(path.join(release, 'latest.yml'), FEED)
    const bytes = Buffer.concat([Buffer.alloc(70_000, 1), Buffer.from('signature')])
    fs.writeFileSync(path.join(signed, 'Skribly-Setup-1.1.0.exe'), bytes)

    const hashes = await applySigned(signed, release)
    const sha512 = createHash('sha512').update(bytes).digest('base64')
    expect(hashes['Skribly-Setup-1.1.0.exe']).toEqual({ sha512, size: bytes.length })
    expect(fs.readFileSync(path.join(release, 'Skribly-Setup-1.1.0.exe'))).toEqual(bytes)
    expect(fs.readFileSync(path.join(release, 'Skribly-Setup-1.1.0.exe.blockmap')).subarray(0, 2)).toEqual(
      Buffer.from([0x1f, 0x8b])
    )
    const feed = fs.readFileSync(path.join(release, 'latest.yml'), 'utf8')
    expect(feed).toContain(`path: Skribly-Setup-1.1.0.exe\nsha512: ${sha512}\n`)
    expect(feed).toContain(`    size: ${bytes.length}\n`)
    fs.rmSync(root, { recursive: true, force: true })
  })

  it('stops when a signed file is not part of the release', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'win-signed-'))
    fs.mkdirSync(path.join(root, 'signed'))
    fs.mkdirSync(path.join(root, 'release'))
    fs.writeFileSync(path.join(root, 'signed', 'Other.exe'), 'x')
    await expect(applySigned(path.join(root, 'signed'), path.join(root, 'release'))).rejects.toThrow(/not in/)
    fs.rmSync(root, { recursive: true, force: true })
  })
})
