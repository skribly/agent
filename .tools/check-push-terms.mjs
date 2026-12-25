#!/usr/bin/env node
/*
 * check-push-terms.mjs: the private-term scan of the pre-push hook. It reads what a push publishes for the first time
 * and looks for the words of the private list (~/.skribly/private-terms.json, or the file SKRIBLY_PRIVATE_TERMS or
 * --terms names). The tips are the local objects of every ref the push updates, branches, tags or any other ref. An
 * annotated tag is read for its message (and its tagger address) and peeled to what it points at; a commit brings every
 * commit reachable from it and from no remote-tracking branch of that remote, whose messages and added lines are
 * scanned, binary files as text; a merge is read as a combined diff for every line that differs from all its parents,
 * and what it takes from a parent is read in that parent's own commits unless the remote has them already; a blob or a
 * tree pushed directly is read whole. The log is split by a random marker drawn for each run, and a file name is taken
 * only from the header that follows a "diff" line, so a message or a line of a file that looks like a diff cannot
 * hide text. The names of the files a commit adds, changes or removes, the name of an annotated tag and the names the
 * pushed refs get on the remote (--refs) are read like text; a name that holds a term is never printed. Paths listed in
 * the repository's own .tools/private-terms.allow (one glob per line, `#` starts a comment; `*` stays inside a folder,
 * `**` crosses folders, a path ending in `/` is a folder) are not scanned: the files that hold private terms on
 * purpose. sync-tools never copies or removes that file. Names and addresses of author, committer and tagger are
 * checked unless the remote is known not to be public: a local folder, or a repository marked "public": false in
 * .tools/synced-from.json or listed without "public": true in .tools/repos.json or .tools/repos.private.json. A remote
 * that is public (marked "public": true there, named in "publicRepos", where `*` matches inside a name, or recorded
 * public in synced-from.json), one whose address cannot be read, and one nobody marked are all checked: the scan fails
 * closed. Ports, user names and a trailing path are read past, so ssh://git@github.com:22/owner/name names owner/name.
 * The private marks are about repositories on GitHub, so they count only for a remote there: an SSH alias is resolved
 * with `ssh -G`, and another or an unknown host counts as public. A hit names the object, the file and line (or the
 * message or address) and the term's position in the list, never the term. Without a list at the default place there is
 * nothing to compare with, so the scan says so and passes; a list that was named and is not there refuses the push.
 * Usage: node .tools/check-push-terms.mjs <remote> [<url>] --tips <sha,...> [--refs "<ref> ..."] [--terms <file>]
 * Exits 0 with no hit, 1 with hits, 2 on wrong usage, 3 when the list exists but cannot be used (not readable, not JSON,
 * no "terms" array or no word in it) or was named and is missing, so the hook refuses the push.
 * Zero dependencies, Node 26.
 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HELP = `check-push-terms.mjs: refuse a push that publishes a private term.

Usage: node .tools/check-push-terms.mjs <remote> [<url>] --tips <sha,...> [--refs "<ref> ..."] [--terms <file>]

  <remote>        the remote's name (or URL) as git passes it to pre-push
  <url>           the remote's URL (default: git remote get-url <remote>)
  --tips <list>   the local objects of the pushed refs (commits, tags, ...), separated by commas
  --refs <list>   the names the refs get on the remote, separated by spaces
  --terms <file>  the private word list (default: $SKRIBLY_PRIVATE_TERMS, else ~/.skribly/private-terms.json)
  --help          print this text

Allow file: .tools/private-terms.allow, one path glob per line.
Exit code 0 with no hit, 1 with hits, 2 on wrong usage, 3 when the private list cannot be used, or was named and is missing.`

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function isAbsent(file) {
  try {
    lstatSync(file)
    return false
  } catch (error) {
    return error?.code === 'ENOENT'
  }
}

export function loadTerms(file, { named = false } = {}) {
  if (isAbsent(file)) {
    return named
      ? { missing: false, terms: [], problem: 'it was named and is not there' }
      : { missing: true, terms: [] }
  }
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    return { missing: false, terms: [], problem: `it cannot be read (${error?.code ?? 'error'})` }
  }
  let data
  try {
    data = JSON.parse(text)
  } catch (error) {
    return {
      missing: false,
      terms: [],
      problem: `it is not valid JSON (${error instanceof Error ? error.name : 'error'})`
    }
  }
  if (!Array.isArray(data?.terms)) return { missing: false, terms: [], problem: 'it has no "terms" array' }
  const terms = data.terms.filter((term) => typeof term === 'string' && term.trim())
  if (terms.length === 0) return { missing: false, terms: [], problem: 'its "terms" array holds no word' }
  return { missing: false, terms }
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

function pathRepo(path) {
  const parts = path.split(/[/\\]+/).filter(Boolean)
  if (parts.length < 2) return null
  const name = parts[1].replace(/\.git$/i, '')
  return name ? `${parts[0]}/${name}`.toLowerCase() : null
}

export function parseRemote(url) {
  const text = String(url ?? '').trim()
  if (!text) return { local: false, host: '', repo: null }
  const scheme = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/is.exec(text)
  if (scheme) {
    if (scheme[1].toLowerCase() === 'file') return { local: true, host: '', repo: null }
    const rest = scheme[2].replace(/^[^@/]*@/, '')
    const slash = rest.indexOf('/')
    const authority = slash === -1 ? rest : rest.slice(0, slash)
    let path = slash === -1 ? '' : rest.slice(slash)
    const colon = authority.indexOf(':')
    if (colon !== -1 && !/^\d*$/.test(authority.slice(colon + 1))) path = `${authority.slice(colon + 1)}${path}`
    const host = (colon === -1 ? authority : authority.slice(0, colon)).toLowerCase()
    return { local: false, isSsh: /ssh/i.test(scheme[1]), host, repo: pathRepo(path) }
  }
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(.*)$/s.exec(text)
  if (scp && !/^[a-z]$/i.test(scp[1]))
    return { local: false, isSsh: true, host: scp[1].toLowerCase(), repo: pathRepo(scp[2]) }
  return { local: true, host: '', repo: null }
}

const GITHUB_HOSTS = new Set(['github.com', 'www.github.com', 'ssh.github.com'])

function isOnGitHub({ host, isSsh }) {
  if (GITHUB_HOSTS.has(host)) return true
  if (!isSsh || !/^[a-z0-9][a-z0-9._-]*$/.test(host)) return false
  try {
    const config = execFileSync('ssh', ['-G', host], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return GITHUB_HOSTS.has((/^hostname (.*)$/m.exec(config)?.[1] ?? '').trim().toLowerCase())
  } catch {
    return false
  }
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

function listed(names, repo) {
  for (const name of names) {
    if (!name.includes('*')) {
      if (name === repo) return true
    } else if (new RegExp(`^${name.split('*').map(escape).join('[^/]*')}$`).test(repo)) return true
  }
  return false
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

export function privateRepos(root) {
  const names = new Set()
  for (const file of ['repos.json', 'repos.private.json']) {
    const registry = readJson(join(root, '.tools', file))
    for (const repo of registry?.repos ?? []) if (repo.public !== true && repo.repo) names.add(repo.repo.toLowerCase())
  }
  const record = readJson(join(root, '.tools', 'synced-from.json'))
  if (record?.public === false && record.repo) names.add(String(record.repo).toLowerCase())
  return names
}

export function addressCheck(root, url) {
  const remote = parseRemote(url)
  if (remote.local) return { checked: false, why: 'the remote is a local folder' }
  if (remote.repo === null)
    return { checked: true, why: 'the remote address names no repository, so it counts as public' }
  if (listed(publicRepos(root), remote.repo)) return { checked: true, why: 'the remote is public' }
  const record = readJson(join(root, '.tools', 'synced-from.json'))
  if (record?.public === true && !record.repo) return { checked: true, why: 'this repository is recorded public' }
  if (privateRepos(root).has(remote.repo)) {
    if (isOnGitHub(remote)) return { checked: false, why: 'the remote is not public' }
    return { checked: true, why: 'the remote is not on GitHub, so it counts as public' }
  }
  return { checked: true, why: 'nothing says the remote is private, so it counts as public' }
}

function unquotePath(name) {
  if (!name.startsWith('"')) return name
  const body = name.slice(1, name.endsWith('"') ? -1 : undefined)
  const bytes = []
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] !== '\\') {
      bytes.push(...Buffer.from(body[i]))
      continue
    }
    const next = body[i + 1]
    const octal = /^[0-7]{3}/.exec(body.slice(i + 1))
    if (octal) {
      bytes.push(Number.parseInt(octal[0], 8))
      i += 3
    } else {
      bytes.push(...Buffer.from({ n: '\n', t: '\t', '"': '"', '\\': '\\' }[next] ?? next ?? ''))
      i += 1
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

export function newMarker() {
  return `\u0001push-terms-${randomBytes(16).toString('hex')}`
}

export function logFormat(marker) {
  return `--format=${marker} commit %h%n%ae%n%ce%n%an%n%cn%n%B%n${marker} end`
}

const IDENTITY = [
  ['author', 'author address'],
  ['committer', 'committer address'],
  ['authorName', 'author name'],
  ['committerName', 'committer name']
]

function shownPath(path, matchers) {
  return matchers.some((matcher) => matcher.re.test(path)) ? '(a name with a private term)' : path
}

export function scanNames(log, { matchers, allow, marker }) {
  const hits = []
  let commit = '?'
  for (const raw of log.split('\0')) {
    const text = raw.replace(/^\n+/, '')
    if (text.startsWith(marker)) {
      commit = text.slice(marker.length).trim()
      continue
    }
    if (text === '' || allow.some((re) => re.test(text))) continue
    for (const matcher of matchers) if (matcher.re.test(text)) hits.push(`commit ${commit} file name ${matcher.label}`)
  }
  return [...new Set(hits)]
}

export function scanLog(log, { matchers, allow, checkAddresses, marker }) {
  const hits = []
  let commit = '?'
  let state = 'none'
  let path = null
  let line = 0
  let columns = 1
  const begin = `${marker} commit `
  const end = `${marker} end`
  const test = (text, at) => {
    for (const matcher of matchers) if (matcher.re.test(text)) hits.push(`${at} ${matcher.label}`)
  }
  for (const raw of log.split('\n')) {
    if (raw.startsWith(begin)) {
      commit = raw.slice(begin.length).trim()
      state = 'author'
      path = null
      continue
    }
    const identity = IDENTITY.findIndex(([name]) => name === state)
    if (identity !== -1) {
      if (checkAddresses) test(raw, `commit ${commit} ${IDENTITY[identity][1]}`)
      state = IDENTITY[identity + 1]?.[0] ?? 'message'
      continue
    }
    if (state === 'message') {
      if (raw === end) state = 'between'
      else test(raw, `commit ${commit} message`)
      continue
    }
    if (/^diff --(?:git|cc|combined) /.test(raw)) {
      state = 'header'
      path = null
      continue
    }
    if (state === 'header') {
      if (raw.startsWith('+++ ')) {
        const name = unquotePath(raw.slice(4).replace(/\t$/, ''))
        path = name === '/dev/null' ? null : name.replace(/^b\//, '')
        continue
      }
      if (!raw.startsWith('@@')) continue
      state = 'hunk'
    }
    if (state !== 'hunk') continue
    const hunk = /^(@{2,}) (?:-\S+ )+\+(\d+)(?:,\d+)? @{2,}/.exec(raw)
    if (hunk) {
      columns = hunk[1].length - 1
      line = Number(hunk[2])
      continue
    }
    const prefix = raw.slice(0, columns)
    if (prefix.length < columns || prefix.includes('-') || /[^ +]/.test(prefix)) continue
    if (prefix.includes('+') && (path === null || !allow.some((re) => re.test(path))))
      test(raw.slice(columns), `commit ${commit} ${path === null ? '?' : shownPath(path, matchers)}:${line}`)
    line += 1
  }
  return [...new Set(hits)]
}

function scanText(text, at, matchers, hits) {
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    for (const matcher of matchers) if (matcher.re.test(lines[index])) hits.push(`${at}:${index + 1} ${matcher.label}`)
  }
}

export function readTag(body) {
  const at = body.indexOf('\n\n')
  const head = at === -1 ? body : body.slice(0, at)
  const message = at === -1 ? '' : body.slice(at + 2)
  const field = (name) => (new RegExp(`^${name} (.*)$`, 'm').exec(head) ?? [])[1] ?? ''
  const tagger = /^(.*?) ?<([^>]*)>/.exec(field('tagger'))
  return {
    object: field('object'),
    type: field('type'),
    name: field('tag'),
    tagger: tagger ? tagger[2] : '',
    taggerName: tagger ? tagger[1] : '',
    message
  }
}

function scanObjects(tips, { matchers, allow, checkAddresses }) {
  const hits = []
  const commits = []
  const test = (text, at) => {
    for (const matcher of matchers) if (matcher.re.test(text)) hits.push(`${at} ${matcher.label}`)
  }
  const allowed = (path) => allow.some((re) => re.test(path))
  for (const tip of tips) {
    let sha = tip
    for (let depth = 0; depth < 32; depth += 1) {
      let type = ''
      try {
        type = git('cat-file', '-t', sha).trim()
      } catch {
        type = ''
      }
      const short = sha.slice(0, 10)
      if (type === 'tag') {
        const tag = readTag(git('cat-file', 'tag', sha))
        test(tag.name, `tag ${short} name`)
        if (checkAddresses) {
          test(tag.tagger, `tag ${short} tagger address`)
          test(tag.taggerName, `tag ${short} tagger name`)
        }
        for (const text of tag.message.split('\n')) test(text, `tag ${short} message`)
        sha = tag.object
        continue
      }
      if (type === 'commit') commits.push(sha)
      else if (type === 'blob') scanText(git('cat-file', 'blob', sha), `blob ${short}`, matchers, hits)
      else if (type === 'tree') {
        for (const entry of git('ls-tree', '-r', '-z', sha).split('\0').filter(Boolean)) {
          const [meta, path] = entry.split('\t')
          const [, kind, blob] = meta.split(' ')
          if (allowed(path)) continue
          test(path, `tree ${short} file name`)
          if (kind === 'blob')
            scanText(git('cat-file', 'blob', blob), `tree ${short} ${shownPath(path, matchers)}`, matchers, hits)
        }
      } else hits.push(`object ${short} could not be read (type ${type || 'unknown'})`)
      break
    }
  }
  return { hits, commits }
}

function main(argv) {
  if (argv.includes('--help')) {
    out(HELP)
    return 0
  }
  const valued = new Set(['--tips', '--refs', '--terms'])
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
  const named = value('--terms') || process.env.SKRIBLY_PRIVATE_TERMS
  const termsFile = named || join(homedir(), '.skribly', 'private-terms.json')
  const list = loadTerms(termsFile, { named: Boolean(named) })
  if (list.missing) {
    out('check-push-terms: no private term list on this machine; the scan is skipped')
    return 0
  }
  if (list.problem) {
    err(
      `check-push-terms: the private term list ${termsFile} cannot be used: ${list.problem}; fix it, or name another one`
    )
    return 3
  }
  const { terms } = list
  const root = git('rev-parse', '--show-toplevel').trim()
  let url = givenUrl
  if (!url) {
    try {
      url = git('remote', 'get-url', remote).trim()
    } catch {
      url = remote
    }
  }
  const addresses = addressCheck(root, url)
  const checkAddresses = addresses.checked
  const matchers = termMatchers(terms)
  const allow = readAllow(root)
  const objects = scanObjects(tips, { matchers, allow, checkAddresses })
  const hits = [...objects.hits]
  for (const [index, ref] of (value('--refs') ?? '').split(/\s+/).filter(Boolean).entries()) {
    for (const matcher of matchers)
      if (matcher.re.test(ref)) hits.push(`pushed ref #${index + 1} name ${matcher.label}`)
  }
  if (objects.commits.length > 0) {
    const marker = newMarker()
    const log = git(
      '-c',
      'core.quotePath=false',
      'log',
      '-p',
      '--text',
      '--no-color',
      '--no-ext-diff',
      '--no-renames',
      '--diff-merges=dense-combined',
      logFormat(marker),
      ...objects.commits,
      '--not',
      `--remotes=${remote}`
    )
    hits.push(...scanLog(log, { matchers, allow, checkAddresses, marker }))
    const names = git(
      'log',
      '-z',
      '--name-only',
      '--no-renames',
      '--diff-merges=dense-combined',
      `--format=${marker}%h`,
      ...objects.commits,
      '--not',
      `--remotes=${remote}`
    )
    hits.push(...scanNames(names, { matchers, allow, marker }))
  }
  const unique = [...new Set(hits)]
  for (const hit of unique) out(hit)
  out(
    `check-push-terms: ${unique.length} hits (${terms.length} private terms; addresses ${checkAddresses ? 'checked' : 'not checked'}: ${addresses.why})`
  )
  return unique.length ? 1 : 0
}

const entry = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : ''
if (entry === realpathSync(fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)))
