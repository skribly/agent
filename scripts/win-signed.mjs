#!/usr/bin/env node
/*
 * Puts the Windows installers signed by SignPath back into release/ and makes the update feed match them. Signing
 * changes the bytes of each .exe, so its SHA-512, size and .blockmap change too; latest.yml would otherwise name the
 * hashes of the unsigned files and electron-updater would refuse the update.
 *
 *   node scripts/win-signed.mjs <signed dir> <release dir>
 *
 * Every .exe in <signed dir> must replace a file of the same name in <release dir>. For each one the .blockmap is
 * built again (electron-builder's own blockmap code, which also returns the SHA-512 and size) when the release had
 * one, and latest.yml gets the new sha512 and size lines. The release workflow runs it only when SignPath is set up
 * (.docs/how-to/code-signing.md); without SignPath nothing calls it.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function updateFeed(text, hashes) {
  const lines = text.split('\n')
  let current = null
  for (let i = 0; i < lines.length; i++) {
    const url = /^\s*- url: (.+)$/.exec(lines[i])
    const top = /^path: (.+)$/.exec(lines[i])
    if (url) current = url[1].trim()
    else if (top) current = top[1].trim()
    else if (/^\S/.test(lines[i]) && !lines[i].startsWith('sha512:')) current = null
    const hash = current ? hashes[current] : undefined
    if (!hash) continue
    if (/^(\s*)sha512: /.test(lines[i])) lines[i] = lines[i].replace(/sha512: .*$/, `sha512: ${hash.sha512}`)
    else if (/^\s+size: /.test(lines[i])) lines[i] = lines[i].replace(/size: .*$/, `size: ${hash.size}`)
  }
  return lines.join('\n')
}

async function hashOf(file) {
  const blockmap = `${file}.blockmap`
  if (fs.existsSync(blockmap)) {
    const require = createRequire(import.meta.url)
    const { buildBlockMap } = require('app-builder-lib/out/targets/blockmap/blockmap.js')
    const info = await buildBlockMap(file, 'gzip', blockmap)
    return { sha512: info.sha512, size: info.size }
  }
  const sha512 = createHash('sha512').update(fs.readFileSync(file)).digest('base64')
  return { sha512, size: fs.statSync(file).size }
}

export async function applySigned(signedDir, releaseDir) {
  const signed = fs.readdirSync(signedDir).filter((name) => name.toLowerCase().endsWith('.exe'))
  if (signed.length === 0) throw new Error(`no signed .exe in ${signedDir}`)
  for (const name of signed) {
    const target = path.join(releaseDir, name)
    if (!fs.existsSync(target)) throw new Error(`${name} was signed but is not in ${releaseDir}`)
    fs.copyFileSync(path.join(signedDir, name), target)
  }
  const entries = await Promise.all(signed.map(async (name) => [name, await hashOf(path.join(releaseDir, name))]))
  const hashes = Object.fromEntries(entries)
  for (const [name, hash] of entries) process.stdout.write(`signed ${name} ${hash.size}\n`)
  const feed = path.join(releaseDir, 'latest.yml')
  if (fs.existsSync(feed)) fs.writeFileSync(feed, updateFeed(fs.readFileSync(feed, 'utf8'), hashes))
  return hashes
}

function isEntry() {
  try {
    return fs.realpathSync(process.argv[1] ?? '') === fs.realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isEntry()) {
  const [signedDir, releaseDir] = process.argv.slice(2)
  if (!signedDir || !releaseDir) {
    process.stderr.write('usage: node scripts/win-signed.mjs <signed dir> <release dir>\n')
    process.exit(2)
  }
  await applySigned(signedDir, releaseDir)
}
