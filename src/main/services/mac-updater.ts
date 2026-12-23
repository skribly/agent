/*
 * Checks for and applies application updates on macOS.
 * It reads latest-mac.yml and the zip from the GitHub Releases of the public repository skribly/agent with no token:
 * on the stable channel from the latest release, on the beta channel from the newest tag of the releases Atom feed,
 * prereleases included (src/shared/update-feed.ts). It verifies the sha512, replaces the app bundle in place after
 * the app quits and then removes the downloaded files. The install script is fixed text: the process id, the bundle
 * paths (the new bundle's name comes from the downloaded zip) and the switches reach it as arguments, so no path is
 * ever read by the shell as a command.
 */
import { app, net } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { downloadBase, newestTag, resolveFeed, type UpdateChannel } from '@shared/update-feed'
import { run } from '../env'
import { netFetch } from './network'

export { newer } from '@shared/update-feed'

const viaElectron = (input: string | URL, init?: RequestInit): Promise<Response> => net.fetch(String(input), init)

const get = (url: string): Promise<Response> => netFetch('updates', url, { cache: 'no-store' }, viaElectron)

const asset = (base: string, name: string): Promise<Response> => get(`${base}/${encodeURIComponent(name)}`)

export interface MacRelease {
  version: string
  url: string
  sha512: string
  size?: number
  base?: string
}

export function parseLatestMac(text: string, arch: string): MacRelease | undefined {
  const version = /^version:\s*['"]?([^'"\n]+)/m.exec(text)?.[1]?.trim()
  if (!version) return undefined
  const files: Array<{ url: string; sha512?: string; size?: number }> = []
  for (const line of text.split('\n')) {
    const url = /^\s*-\s*url:\s*(\S+)/.exec(line)?.[1]
    if (url) files.push({ url })
    const sha = /^\s+sha512:\s*(\S+)/.exec(line)?.[1]
    if (sha && files.length && !files[files.length - 1].sha512) files[files.length - 1].sha512 = sha
    const size = /^\s+size:\s*(\d+)/.exec(line)?.[1]
    if (size && files.length) files[files.length - 1].size = Number(size)
  }
  const zips = files.filter(
    (f): f is { url: string; sha512: string; size?: number } => f.url.endsWith('.zip') && Boolean(f.sha512)
  )
  const pick =
    zips.find((f) => f.url.includes(arch === 'arm64' ? 'arm64' : 'x64')) ||
    zips.find((f) => !/arm64|x64/.test(f.url)) ||
    zips[0]
  return pick ? { version, url: pick.url, sha512: pick.sha512, size: pick.size } : undefined
}

async function releaseBase(channel: UpdateChannel): Promise<string> {
  const plan = resolveFeed('darwin', channel)
  if (plan.system !== 'mac' || !plan.releasesAtom) return downloadBase()
  const res = await get(plan.releasesAtom)
  if (!res.ok) throw new Error(`Serwer aktualizacji odpowiedział HTTP ${res.status}.`)
  const tag = newestTag(await res.text())
  if (!tag) throw new Error('Nie znaleziono żadnego wydania.')
  return downloadBase(tag)
}

export async function fetchRelease(channel: UpdateChannel = 'stable'): Promise<MacRelease | undefined> {
  const base = await releaseBase(channel)
  const res = await asset(base, 'latest-mac.yml')
  if (res.status === 404) throw new Error('Nie znaleziono wydania z plikiem latest-mac.yml.')
  if (!res.ok) throw new Error(`Serwer aktualizacji odpowiedział HTTP ${res.status}.`)
  const release = parseLatestMac(await res.text(), process.arch)
  return release && { ...release, base }
}

export async function download(release: MacRelease, progress: (pct: number) => void): Promise<string> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-update-'))
  let out: fs.WriteStream | undefined
  try {
    const zip = path.join(dir, 'update.zip')
    const res = await asset(release.base ?? downloadBase(), release.url)
    if (!res.ok || !res.body) throw new Error(`Pobieranie aktualizacji: HTTP ${res.status}.`)
    const total = Number(res.headers.get('content-length')) || release.size || 0
    const hash = createHash('sha512')
    let got = 0
    await pipeline(
      Readable.fromWeb(res.body as never),
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const chunk of chunks) {
          hash.update(chunk)
          got += chunk.length
          if (total) progress(Math.round((got / total) * 100))
          yield chunk
        }
      },
      (out = fs.createWriteStream(zip))
    )
    if (hash.digest('base64') !== release.sha512)
      throw new Error('Suma kontrolna aktualizacji się nie zgadza — pobieranie przerwane.')
    const unpack = path.join(dir, 'app')
    fs.mkdirSync(unpack)
    const r = await run('/usr/bin/ditto', ['-x', '-k', zip, unpack], { timeout: 300_000 })
    if (r.code !== 0) throw new Error(`Rozpakowanie aktualizacji: ${r.stderr.trim()}`)
    const bundle = fs.readdirSync(unpack).find((n) => n.endsWith('.app'))
    if (!bundle) throw new Error('W paczce aktualizacji nie ma aplikacji.')
    return path.join(unpack, bundle)
  } catch (error) {
    const file = out
    if (file && !file.closed) await new Promise<void>((resolve) => file.once('close', () => resolve()))
    fs.rmSync(dir, { recursive: true, force: true })
    throw error
  }
}

export const currentBundle = (): string => path.resolve(process.execPath, '..', '..', '..')

export const INSTALL_SCRIPT = `#!/bin/sh
pid="$1"; target="$2"; bundle="$3"; relaunch="$4"; downloaded="$5"
while kill -0 "$pid" 2>/dev/null; do sleep 0.3; done
rm -rf "$target.old"
mv "$target" "$target.old" && /usr/bin/ditto "$bundle" "$target" && rm -rf "$target.old" || { rm -rf "$target"; mv "$target.old" "$target"; }
/usr/bin/xattr -dr com.apple.quarantine "$target" 2>/dev/null
if [ "$relaunch" = 1 ]; then /usr/bin/open "$target"; fi
if [ -n "$downloaded" ]; then rm -rf "$downloaded"; fi
`

export function installCommand(
  newBundle: string,
  relaunch: boolean,
  target: string = currentBundle(),
  pid: number = process.pid
): { script: string; args: string[] } {
  const downloaded = path.dirname(path.dirname(newBundle))
  const ownDownload =
    path.dirname(downloaded) === path.resolve(os.tmpdir()) && path.basename(downloaded).startsWith('skribly-update-')
  const script = path.join(path.dirname(newBundle), 'install.sh')
  return { script, args: [String(pid), target, newBundle, relaunch ? '1' : '0', ownDownload ? downloaded : ''] }
}

export function installOnQuit(newBundle: string, relaunch: boolean): void {
  const { script, args } = installCommand(newBundle, relaunch)
  fs.writeFileSync(script, INSTALL_SCRIPT, { mode: 0o755 })
  spawn('/bin/sh', [script, ...args], { detached: true, stdio: 'ignore' }).unref()
  void app
}
