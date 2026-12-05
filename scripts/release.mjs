#!/usr/bin/env node
/*
 * The release files of Skribly Agent in one place: the release home (the GitHub Releases of the public repository
 * skribly/agent itself), the fixed download names beside the versioned installers, the update feeds and the checks
 * the release workflow runs on them. A tag v<major>.<minor>.<patch> makes a full release, a tag with -beta.<n> a
 * prerelease that only the beta channel of the app installs.
 *
 *   node scripts/release.mjs guard <tag>              fail unless <tag> is v + package.json version and sits on main
 *   node scripts/release.mjs kind <tag>               print prerelease for a -beta tag, else release
 *   node scripts/release.mjs files <version> <dir>    check every installer and feed, add the fixed names, write SHA256SUMS.txt
 *   node scripts/release.mjs table                    the fixed-name table of .docs/how-to/updates-and-releases.md
 *
 * The workflow (.github/workflows/release.yml), test/release.test.ts and the how-to read this table, so the names the
 * download page links to and the names a release holds cannot drift apart.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const RELEASE_OWNER = 'skribly'
export const RELEASE_REPO = 'agent'
export const RELEASE_HOME = `${RELEASE_OWNER}/${RELEASE_REPO}`
export const LATEST_DOWNLOAD = `https://github.com/${RELEASE_HOME}/releases/latest/download`

export const FIXED = [
  {
    system: 'macOS',
    what: 'disk image, Apple Silicon, arm64',
    fixed: 'Skribly-mac-arm64.dmg',
    versioned: 'Skribly-{version}-arm64.dmg'
  },
  {
    system: 'macOS',
    what: 'disk image, Intel, x64',
    fixed: 'Skribly-mac-x64.dmg',
    versioned: 'Skribly-{version}-x64.dmg'
  },
  {
    system: 'Windows',
    what: 'installer, x64 and arm64 in one file',
    fixed: 'Skribly-Setup.exe',
    versioned: 'Skribly-Setup-{version}.exe'
  },
  {
    system: 'Windows',
    what: 'installer, x64',
    fixed: 'Skribly-Setup-x64.exe',
    versioned: 'Skribly-Setup-{version}-x64.exe'
  },
  {
    system: 'Windows',
    what: 'installer, arm64',
    fixed: 'Skribly-Setup-arm64.exe',
    versioned: 'Skribly-Setup-{version}-arm64.exe'
  },
  {
    system: 'Windows',
    what: 'portable, x64, no install and no automatic update',
    fixed: 'Skribly-Portable-x64.exe',
    versioned: 'Skribly-Portable-{version}-x64.exe'
  },
  {
    system: 'Linux',
    what: 'AppImage, x86_64',
    fixed: 'Skribly-linux-x86_64.AppImage',
    versioned: 'Skribly-{version}-x86_64.AppImage'
  },
  {
    system: 'Linux',
    what: 'Debian and Ubuntu package, amd64',
    fixed: 'Skribly-linux-amd64.deb',
    versioned: 'Skribly-{version}-amd64.deb'
  },
  {
    system: 'Linux',
    what: 'Fedora and openSUSE package, x86_64',
    fixed: 'Skribly-linux-x86_64.rpm',
    versioned: 'Skribly-{version}-x86_64.rpm'
  }
]

export const FEEDS = ['latest.yml', 'latest-mac.yml', 'latest-linux.yml']
export const MAC_ZIPS = ['Skribly-{version}-arm64-mac.zip', 'Skribly-{version}-x64-mac.zip']
export const SUMS = 'SHA256SUMS.txt'

const fill = (name, version) => name.replaceAll('{version}', version)

export const requiredFiles = (version) => [
  ...FIXED.map((f) => fill(f.versioned, version)),
  ...MAC_ZIPS.map((z) => fill(z, version)),
  ...FEEDS
]

const TAG = /^v\d+\.\d+\.\d+(?:-beta\.\d+)?$/

export const isPrerelease = (tag) => /-beta\.\d+$/.test(tag)

export function checkTag({ tag, version, onMain }) {
  const problems = []
  if (!TAG.test(tag)) problems.push(`tag "${tag}" is not v<major>.<minor>.<patch> or v<major>.<minor>.<patch>-beta.<n>`)
  if (tag !== `v${version}`) problems.push(`tag "${tag}" is not v + the package.json version "${version}"`)
  if (!onMain) problems.push(`the commit of "${tag}" is not on main`)
  return problems
}

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')

export function prepareFiles(dir, version) {
  const missing = requiredFiles(version).filter((name) => !fs.existsSync(path.join(dir, name)))
  if (missing.length) throw new Error(`missing in ${dir}: ${missing.join(', ')}`)
  for (const f of FIXED) fs.copyFileSync(path.join(dir, fill(f.versioned, version)), path.join(dir, f.fixed))
  const absent = FIXED.map((f) => f.fixed).filter((name) => !fs.existsSync(path.join(dir, name)))
  if (absent.length) throw new Error(`fixed names not written: ${absent.join(', ')}`)
  const files = fs
    .readdirSync(dir)
    .filter((name) => name !== SUMS && fs.statSync(path.join(dir, name)).isFile())
    .toSorted()
  const sums = files.map((name) => `${sha256(path.join(dir, name))}  ${name}`).join('\n') + '\n'
  fs.writeFileSync(path.join(dir, SUMS), sums)
  return [...files, SUMS]
}

export function fixedTable() {
  const rows = FIXED.map((f) => `| ${f.system} | ${f.what} | \`${f.fixed}\` | \`${f.versioned}\` |`)
  return ['| System | File | Fixed name | Versioned name |', '| --- | --- | --- | --- |', ...rows].join('\n')
}

const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

function guard(tag) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
  let tagged
  try {
    tagged = git(['rev-parse', '--verify', '-q', `refs/tags/${tag}^{commit}`])
  } catch (error) {
    throw new Error(`tag "${tag}" does not exist`, { cause: error })
  }
  const head = git(['rev-parse', 'HEAD'])
  if (head !== tagged) throw new Error(`the checkout (${head}) is not the commit of ${tag} (${tagged})`)
  let onMain = true
  try {
    git(['merge-base', '--is-ancestor', tagged, 'refs/remotes/origin/main'])
  } catch {
    onMain = false
  }
  const problems = checkTag({ tag, version, onMain })
  if (problems.length) throw new Error(problems.join('; '))
  return version
}

function main(argv) {
  const [command, ...rest] = argv
  if (command === 'guard' && rest[0]) {
    const version = guard(rest[0])
    process.stdout.write(`${version}\n`)
    return
  }
  if (command === 'kind' && rest[0]) {
    process.stdout.write(`${isPrerelease(rest[0]) ? 'prerelease' : 'release'}\n`)
    return
  }
  if (command === 'files' && rest[0] && rest[1]) {
    for (const name of prepareFiles(rest[1], rest[0])) process.stdout.write(`${name}\n`)
    return
  }
  if (command === 'table') {
    process.stdout.write(`${fixedTable()}\n`)
    return
  }
  process.stderr.write('Usage: node scripts/release.mjs guard <tag> | kind <tag> | files <version> <dir> | table\n')
  process.exitCode = 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`release: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
