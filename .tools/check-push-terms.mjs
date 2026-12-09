#!/usr/bin/env node
/*
 * check-push-terms.mjs: the private-term scan of the pre-push hook. It reads the commits a push publishes for the
 * first time (reachable from the pushed tips and from no remote-tracking branch of that remote) and looks for the
 * words of the private list (~/.skribly/private-terms.json, or the file SKRIBLY_PRIVATE_TERMS or --terms names) in
 * every added line and every commit message. Paths listed in the repository's own .tools/private-terms.allow (one
 * glob per line, `#` starts a comment; `*` stays inside a folder, `**` crosses folders, a path ending in `/` is a
 * folder) are not scanned: the files that hold private terms on purpose. sync-tools never copies or removes that
 * file. Author and committer addresses are checked only when the remote is a public repository: one marked
 * "public": true in .tools/repos.json, named in its "publicRepos", or recorded as public in .tools/synced-from.json.
 * A record marked public without the repository's name (an older sync-tools wrote it so) makes every GitHub remote
 * count as public: the repository itself is public, so its addresses are checked wherever it is pushed.
 * A hit names the commit, the file and line (or the message or address) and the term's position in the list, never
 * the term. Without the private list there is nothing to compare with, so the scan says so and passes.
 * Usage: node .tools/check-push-terms.mjs <remote> [<url>] --tips <sha,...> [--terms <file>]
 * Exits 0 with no hit, 1 with hits, 2 on wrong usage. Zero dependencies, Node 26.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HELP = `check-push-terms.mjs: refuse a push that publishes a private term.

Usage: node .tools/check-push-terms.mjs <remote> [<url>] --tips <sha,...> [--terms <file>]

  <remote>        the remote's name (or URL) as git passes it to pre-push
  <url>           the remote's URL (default: git remote get-url <remote>)
  --tips <list>   the pushed commits, separated by commas
  --terms <file>  the private word list (default: $SKRIBLY_PRIVATE_TERMS, else ~/.skribly/private-terms.json)
  --help          print this text

Allow file: .tools/private-terms.allow, one path glob per line.
Exit code 0 with no hit, 1 with hits, 2 on wrong usage.`

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function loadTerms(file) {
  if (!file || !existsSync(file)) return null
  try {
    const list = JSON.parse(readFileSync(file, 'utf8')).terms
    return Array.isArray(list) ? list.filter((term) => typeof term === 'string' && term.trim()) : null
  } catch {
    return null
  }
}

export function termMatchers(terms) {
  return terms.map((term, index) => ({
    label: `private-term #${index + 1}`,
    re: new RegExp(`(?<![\\p{L}\\p{N}])${escape(term)}(?![\\p{L}\\p{N}])`, 'iu')
  }))
}

export function globToRegExp(glob) {
  const folder = glob.endsWith('/')
  let source = ''
  const text = folder ? glob.slice(0, -1) : glob
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '*' && text[i + 1] === '*') {
      source += '.*'
      i += 1
      if (text[i + 1] === '/') i += 1
    } else if (char === '*') source += '[^/]*'
    else if (char === '?') source += '[^/]'
    else source += escape(char)
  }
  return new RegExp(`^${source}${folder ? '(/.*)?' : ''}$`)
}

export function readAllow(root) {
  const file = join(root, '.tools', 'private-terms.allow')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter(Boolean)
    .map(globToRegExp)
}

export function repoOfUrl(url) {
  const match = /github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(String(url ?? '').trim())
  return match ? `${match[1]}/${match[2]}`.toLowerCase() : null
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

export function publicRepos(root) {
  const names = new Set()
  const registry = readJson(join(root, '.tools', 'repos.json'))
  for (const repo of registry?.repos ?? []) if (repo.public === true && repo.repo) names.add(repo.repo.toLowerCase())
  for (const repo of registry?.publicRepos ?? []) names.add(String(repo).toLowerCase())
  const record = readJson(join(root, '.tools', 'synced-from.json'))
  if (record?.public === true && record.repo) names.add(String(record.repo).toLowerCase())
  return names
}

export function addressesChecked(root, remoteRepo) {
  if (remoteRepo === null) return false
  if (publicRepos(root).has(remoteRepo)) return true
  const record = readJson(join(root, '.tools', 'synced-from.json'))
  return record?.public === true && !record.repo
}

const MARK = '\u0001commit '

export function scanLog(log, { matchers, allow, checkAddresses }) {
  const hits = []
  let commit = '?'
  let state = 'none'
  let path = null
  let line = 0
  let previous = ''
  const test = (text, at) => {
    for (const matcher of matchers) if (matcher.re.test(text)) hits.push(`${at} ${matcher.label}`)
  }
  for (const raw of log.split('\n')) {
    const before = previous
    previous = raw
    if (raw.startsWith(MARK)) {
      commit = raw.slice(MARK.length).trim()
      state = 'author'
      path = null
      continue
    }
    if (state === 'author') {
      if (checkAddresses) test(raw, `commit ${commit} author address`)
      state = 'committer'
      continue
    }
    if (state === 'committer') {
      if (checkAddresses) test(raw, `commit ${commit} committer address`)
      state = 'message'
      continue
    }
    if (state === 'message') {
      if (raw.startsWith('diff --git ')) state = 'diff'
      else {
        test(raw, `commit ${commit} message`)
        continue
      }
    }
    if (raw.startsWith('diff --git ')) {
      path = null
      continue
    }
    if (raw.startsWith('+++ ') && before.startsWith('--- ')) {
      const name = raw.slice(4)
      path = name === '/dev/null' ? null : name.replace(/^b\//, '')
      continue
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw)
    if (hunk) {
      line = Number(hunk[1])
      continue
    }
    if (raw.startsWith('+') && path !== null) {
      if (!allow.some((re) => re.test(path))) test(raw.slice(1), `commit ${commit} ${path}:${line}`)
      line += 1
    } else if (raw.startsWith(' ')) line += 1
  }
  return [...new Set(hits)]
}

function main(argv) {
  if (argv.includes('--help')) {
    out(HELP)
    return 0
  }
  const valued = new Set(['--tips', '--terms'])
  const value = (flag) => {
    const at = argv.indexOf(flag)
    return at === -1 ? undefined : argv[at + 1]
  }
  const positional = argv.filter((arg, index) => !valued.has(arg) && !valued.has(argv[index - 1]))
  const tips = (value('--tips') ?? '').split(',').filter((sha) => /^[0-9a-f]{7,64}$/i.test(sha))
  if (positional.length < 1 || positional.length > 2 || tips.length === 0) {
    err(HELP)
    return 2
  }
  const [remote, givenUrl] = positional
  const termsFile =
    value('--terms') ?? process.env.SKRIBLY_PRIVATE_TERMS ?? join(homedir(), '.skribly', 'private-terms.json')
  const terms = loadTerms(termsFile)
  if (!terms || terms.length === 0) {
    out('check-push-terms: no private term list on this machine; the scan is skipped')
    return 0
  }
  const root = git('rev-parse', '--show-toplevel').trim()
  let url = givenUrl
  if (!url) {
    try {
      url = git('remote', 'get-url', remote).trim()
    } catch {
      url = remote
    }
  }
  const remoteRepo = repoOfUrl(url)
  const checkAddresses = addressesChecked(root, remoteRepo)
  const log = git(
    'log',
    '-p',
    '--no-color',
    '--no-ext-diff',
    '--no-renames',
    `--format=${MARK}%h%n%ae%n%ce%n%B`,
    ...tips,
    '--not',
    `--remotes=${remote}`
  )
  const hits = scanLog(log, { matchers: termMatchers(terms), allow: readAllow(root), checkAddresses })
  for (const hit of hits) out(hit)
  out(
    `check-push-terms: ${hits.length} hits (${terms.length} private terms; addresses ${checkAddresses ? 'checked: the remote is public' : 'not checked: the remote is not public'})`
  )
  return hits.length ? 1 : 0
}

const entry = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : ''
if (entry === realpathSync(fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)))
