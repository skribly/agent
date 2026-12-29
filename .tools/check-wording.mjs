/*
 * check-wording.mjs: the wording check of the public sites (rules.md, section
 * 3). It reads every HTML, JS, JSON, XML, webmanifest, SVG and text file under
 * the given paths (never node_modules) and prints one line per term of the
 * private list that it finds, then a count per group. The list is
 * .tools/wording.json beside this script where core keeps it; a repository
 * that carries no list reads the person's own ~/.skribly/private-terms.json
 * ({"terms": ["..."]}, one group "private-term", each term a phrase, a hit
 * named by its position in the list and never by its text), and with neither
 * file the check is skipped with exit code 0.
 * Text is matched after HTML entities are decoded; a phrase also matches across
 * white space, a line break and simple inline tags. A term marked "in": "text"
 * is looked for only where a person reads it: the text of markup outside
 * script and style elements, the values of the attributes a browser shows or
 * speaks, and plain text files; never in script or data files. A hit that lies inside an "allow" phrase is skipped.
 * The list is private: a file named wording.json or private-terms.json with the shape of a list
 * inside a scanned path fails the check. Names that must not be readable even
 * in a private repository (an employer, a client, a private product) are kept
 * as salted SHA-256 hashes of their words: --write-list makes that list from
 * the plain source, which stays in core alone.
 * Usage: node .tools/check-wording.mjs <file or folder>... [--list <file>] [--max <n>] [--help]
 * Zero dependencies, Node 26.
 */
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.xhtml',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.xml',
  '.webmanifest',
  '.svg',
  '.txt'
])
const MARKUP = new Set(['.html', '.htm', '.xhtml', '.xml', '.svg'])
const TEXT_FILES = new Set(['.txt'])
const SCOPES = ['all', 'text']
const UNREAD_ELEMENTS = /^(?:script|style)$/i
const TEXT_ATTRIBUTES =
  /\s(?:alt|title|aria-label|aria-valuetext|aria-description|aria-roledescription|placeholder|content|label|summary)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
const ESCAPE_FILES = new Set(['.js', '.mjs', '.cjs', '.json', '.webmanifest'])
const SKIP_DIRS = new Set(['node_modules', '.git'])
const LIST_NAME = 'wording.json'
const SOURCE_NAME = 'wording.source.json'
const PRIVATE_NAME = 'private-terms.json'
const PRIVATE_TERMS = join(homedir(), '.skribly', PRIVATE_NAME)
const PRIVATE_GROUP = 'private-term'
const LIST_NAMES = new Set([LIST_NAME, SOURCE_NAME, PRIVATE_NAME])
const WORDS = /[\p{L}\p{N}]+/gu
const WORD_GAP = /^[\s-]{1,3}$/
const SEPARATOR = '\u0001'
const MATCH_KINDS = ['word', 'phrase', 'regex']

const INLINE_TAGS = new Set([
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'cite',
  'code',
  'data',
  'del',
  'dfn',
  'em',
  'i',
  'ins',
  'kbd',
  'mark',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'tspan',
  'u',
  'var',
  'wbr'
])

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  shy: '',
  zwnj: '',
  zwj: '',
  euro: '€',
  pound: '£',
  cent: '¢',
  yen: '¥',
  curren: '¤',
  copy: '©',
  reg: '®',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bdquo: '„',
  middot: '·',
  bull: '•'
}

const HELP = `check-wording.mjs: fail when a public file holds a term of the private wording list.

Usage: node .tools/check-wording.mjs <file or folder>... [--list <file>] [--max <n>]
       node .tools/check-wording.mjs --write-list <source> <output>

  path        a file or a folder (a built site: dist, site/dist, ...)
  --list f    use this list instead of the default one (for tests)
  --max n     print at most n hit lines (default 40); the counts stay complete
  --write-list source output
              write the list that is copied to other repositories: every term of the
              source marked "private": true becomes a salted hash of its words, so the
              name cannot be read from the file; the salt of an existing output is kept
  --help      print this text

Reads .html .htm .xhtml .js .mjs .cjs .json .xml .webmanifest .svg and .txt files under the
paths (never node_modules). Prints "<file>:<line>: <group>: <term>" per hit, then a count per
group. Text is matched after HTML entities are decoded. A hit inside an "allow" phrase of the
list is skipped.

Default list: .tools/wording.json beside this script when it exists, else
~/.skribly/private-terms.json; with neither file nothing is checked and the exit code is 0.
A private terms file is { "terms": [ "..." ] }: one group "private-term", every term a
phrase, case-insensitive, and a hit names the term's position (#1, #2, ...), not its text.

List format: { "groups": { "<group>": { "why": "...", "terms": [ { "term": "...", "match":
"word" | "phrase" | "regex", "caseSensitive": false, "in": "all" | "text" } ] } },
"allow": [ "<phrase>" ] }.
  word    the term as a whole word (letters and digits on either side break the match)
  phrase  the words in order with any white space between them, also across a line break and
          across inline tags such as <b> and <span>
  regex   a JavaScript pattern
  in      "all" (the default) looks everywhere; "text" looks only where a person reads: the
          text of markup outside script and style elements, the attributes a browser shows
          or speaks (alt, title, aria-label, aria-valuetext, placeholder, content, ...) and
          plain text files, never script or data files, where the same characters are code

A hashed term is { "hash": "<sha256>", "lengths": [<letters of each word>], "caseSensitive":
false } and needs a "salt" at the top of the list; it matches those words in a row, with
white space or a hyphen between them, and the line of a hit shows the text that was found.

The list is private: a file named wording.json, wording.source.json or private-terms.json
with the shape of a list inside a scanned path is a failure of its own, because the list must never reach a
public output.
Exit code 0 when nothing is found, 1 on a hit, a leaked list or no files, 2 on a usage error.
`

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

class UsageError extends Error {}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const digest = (salt, words) =>
  createHash('sha256')
    .update(`${salt}\n${words.join(' ')}`)
    .digest('hex')
const isLetterOrDigit = (char) => /^[\p{L}\p{N}]$/u.test(char)

function loadList(path) {
  let data
  try {
    data = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new UsageError(`cannot read the list ${path}: ${error.message}`)
  }
  if (data && typeof data === 'object' && !data.groups && Array.isArray(data.terms)) data = fromTerms(data.terms)
  if (!data || typeof data !== 'object' || !data.groups || typeof data.groups !== 'object') {
    throw new UsageError(`the list ${path} has no "groups" object`)
  }
  const entries = []
  const hashed = []
  for (const [group, body] of Object.entries(data.groups)) {
    if (!body || !Array.isArray(body.terms)) throw new UsageError(`group "${group}" has no "terms" array`)
    for (const item of body.terms) {
      if (item && typeof item.hash === 'string') {
        const lengths = item.lengths
        if (!/^[0-9a-f]{64}$/.test(item.hash)) throw new UsageError(`group "${group}" has a hash that is not SHA-256`)
        if (!Array.isArray(lengths) || lengths.length < 1 || lengths.length > 4)
          throw new UsageError(`a hashed term of "${group}" needs "lengths" for one to four words`)
        if (lengths.some((size) => !Number.isInteger(size) || size < 1 || size > 40))
          throw new UsageError(`a hashed term of "${group}" has a word length that is not between 1 and 40`)
        if (typeof data.salt !== 'string' || data.salt.length < 16)
          throw new UsageError('a list with hashed terms needs a "salt" of at least 16 characters')
        hashed.push({ group, hash: item.hash, lengths, caseSensitive: item.caseSensitive === true })
        continue
      }
      if (!item || typeof item.term !== 'string' || item.term.trim() === '')
        throw new UsageError(`group "${group}" has a term that is not a text`)
      if (!MATCH_KINDS.includes(item.match))
        throw new UsageError(`term "${item.term}" of "${group}": "match" must be one of ${MATCH_KINDS.join(', ')}`)
      if (item.in !== undefined && !SCOPES.includes(item.in))
        throw new UsageError(`term "${item.term}" of "${group}": "in" must be one of ${SCOPES.join(', ')}`)
      const term = item.term.trim()
      const shown = item.label ?? term
      const flags = `gu${item.caseSensitive === true ? '' : 'i'}`
      let source
      if (item.match === 'regex') source = term
      else {
        const escaped = item.match === 'phrase' ? term.split(/\s+/).map(escapeRegex).join('\\s+') : escapeRegex(term)
        const before = isLetterOrDigit(term[0]) ? '(?<![\\p{L}\\p{N}])' : ''
        const after = isLetterOrDigit(term[term.length - 1]) ? '(?![\\p{L}\\p{N}])' : ''
        source = `${before}${escaped}${after}`
      }
      try {
        entries.push({
          group,
          term: shown,
          kind: item.match,
          scope: item.in ?? 'all',
          regex: new RegExp(source, flags)
        })
      } catch (error) {
        throw new UsageError(`term "${shown}" of "${group}" is not a valid pattern: ${error.message}`)
      }
    }
    if (!entries.some((entry) => entry.group === group))
      entries.push({ group, term: '', kind: 'none', scope: 'all', regex: null })
  }
  const allow = data.allow ?? []
  if (!Array.isArray(allow) || allow.some((phrase) => typeof phrase !== 'string' || phrase.trim() === ''))
    throw new UsageError('"allow" must be a list of non-empty texts')
  const allowed = allow.map((phrase) => new RegExp(phrase.trim().split(/\s+/).map(escapeRegex).join('\\s+'), 'gu'))
  return {
    groups: Object.keys(data.groups),
    entries: entries.filter((entry) => entry.regex),
    allowed,
    hashed,
    salt: data.salt
  }
}

function fromTerms(terms) {
  return {
    groups: {
      [PRIVATE_GROUP]: {
        terms: terms.map((term, index) => {
          if (typeof term !== 'string' || term.trim() === '')
            throw new UsageError(`private term #${index + 1} is not a text`)
          return { term, match: 'phrase', label: `#${index + 1}` }
        })
      }
    }
  }
}

function defaultList() {
  const shipped = join(dirname(fileURLToPath(import.meta.url)), LIST_NAME)
  if (existsSync(shipped)) return shipped
  return existsSync(PRIVATE_TERMS) ? PRIVATE_TERMS : null
}

function hashedHits(view, list, skip, record) {
  if (list.hashed.length === 0) return
  const words = [...view.text.matchAll(WORDS)]
  for (const term of list.hashed) {
    const count = term.lengths.length
    for (let at = 0; at + count <= words.length; at += 1) {
      let fits = true
      for (let k = 0; k < count && fits; k += 1) {
        const word = words[at + k]
        if (word[0].length !== term.lengths[k]) fits = false
        else if (k > 0) {
          const before = words[at + k - 1]
          fits = WORD_GAP.test(view.text.slice(before.index + before[0].length, word.index))
        }
      }
      if (!fits) continue
      const found = words.slice(at, at + count).map((word) => (term.caseSensitive ? word[0] : word[0].toLowerCase()))
      if (digest(list.salt, found) !== term.hash) continue
      const last = words[at + count - 1]
      const end = last.index + last[0].length
      if (skip.some(([from, to]) => words[at].index >= from && end <= to)) continue
      record(term.group, term.hash, words[at].index, view.text.slice(words[at].index, end).replace(/\s+/g, ' '))
    }
  }
}

function writeList(sourcePath, outPath) {
  let source
  try {
    source = JSON.parse(readFileSync(sourcePath, 'utf8'))
  } catch (error) {
    throw new UsageError(`cannot read the source list ${sourcePath}: ${error.message}`)
  }
  if (!source || typeof source !== 'object' || !source.groups || typeof source.groups !== 'object')
    throw new UsageError(`the source list ${sourcePath} has no "groups" object`)
  let salt = null
  try {
    const previous = JSON.parse(readFileSync(outPath, 'utf8'))
    if (typeof previous.salt === 'string' && previous.salt.length >= 16) salt = previous.salt
  } catch {
    salt = null
  }
  salt ??= randomBytes(16).toString('hex')
  const groups = {}
  for (const [group, body] of Object.entries(source.groups)) {
    if (!body || !Array.isArray(body.terms)) throw new UsageError(`group "${group}" has no "terms" array`)
    const terms = body.terms.map((item) => {
      if (!item || item.private !== true) return item
      if (typeof item.term !== 'string' || !['word', 'phrase'].includes(item.match))
        throw new UsageError(`a private term of "${group}" must be a word or a phrase`)
      const words = item.term.match(WORDS) ?? []
      const plain = item.term.replace(WORDS, '').replace(/[\s-]/g, '')
      if (words.length < 1 || words.length > 4 || plain !== '')
        throw new UsageError(`a private term of "${group}" must be one to four words joined by spaces or hyphens`)
      const sensitive = item.caseSensitive === true
      const found = words.map((word) => (sensitive ? word : word.toLowerCase()))
      return { hash: digest(salt, found), lengths: words.map((word) => word.length), caseSensitive: sensitive }
    })
    groups[group] = { ...body, terms }
  }
  writeFileSync(outPath, `${JSON.stringify({ salt, groups, allow: source.allow ?? [] }, null, 2)}\n`)
}

function makeBuilder(escapes = false) {
  return { parts: [], length: 0, segments: [], escapes }
}

function push(builder, text, source, exact) {
  if (text === '') return
  builder.segments.push({ view: builder.length, source, exact })
  builder.parts.push(text)
  builder.length += text.length
}

const DECODE =
  /&(?:#[xX]([0-9a-fA-F]{1,6});?|#(\d{1,7});?|([A-Za-z][A-Za-z0-9]{1,31});)|[\u00ad\u200b-\u200d\u2060\ufeff]/g
const DECODE_ESCAPES =
  /&(?:#[xX]([0-9a-fA-F]{1,6});?|#(\d{1,7});?|([A-Za-z][A-Za-z0-9]{1,31});)|\\u([0-9a-fA-F]{4})|\\([ntr/])|[\u00ad\u200b-\u200d\u2060\ufeff]/g
const ESCAPED = { n: '\n', t: '\t', r: '\r', '/': '/' }

function decodeInto(builder, text, from, to) {
  const slice = text.slice(from, to)
  let last = 0
  for (const match of slice.matchAll(builder.escapes ? DECODE_ESCAPES : DECODE)) {
    push(builder, slice.slice(last, match.index), from + last, true)
    last = match.index + match[0].length
    let decoded = null
    if (match[0].length === 1) decoded = ''
    else if (match[1] !== undefined || match[2] !== undefined) {
      const code = match[1] !== undefined ? parseInt(match[1], 16) : parseInt(match[2], 10)
      if (code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) decoded = String.fromCodePoint(code)
    } else if (match[3] !== undefined) {
      if (Object.hasOwn(NAMED_ENTITIES, match[3])) decoded = NAMED_ENTITIES[match[3]]
    } else if (match[4] !== undefined) {
      const code = parseInt(match[4], 16)
      if (!(code >= 0xd800 && code <= 0xdfff)) decoded = String.fromCodePoint(code)
    } else if (match[5] !== undefined) decoded = ESCAPED[match[5]]
    if (decoded === null) push(builder, match[0], from + match.index, true)
    else push(builder, decoded, from + match.index, false)
  }
  push(builder, slice.slice(last), from + last, true)
}

export function tagMatches(source) {
  const n = source.length
  const found = []
  let commentsOpen = false
  const openQuote = { '"': false, "'": false }
  let i = 0
  while (i < n) {
    if (source[i] !== '<') {
      i += 1
      continue
    }
    if (source.startsWith('<!--', i)) {
      const close = commentsOpen ? -1 : source.indexOf('-->', i + 4)
      if (close === -1) commentsOpen = true
      if (close !== -1) {
        found.push({ index: i, text: source.slice(i, close + 3), name: undefined })
        i = close + 3
        continue
      }
    }
    let p = i + 1
    if (source[p] === '/') p += 1
    if (p < n && /[A-Za-z]/.test(source[p])) {
      const nameStart = p
      p += 1
      while (p < n && /[A-Za-z0-9:-]/.test(source[p])) p += 1
      const name = source.slice(nameStart, p)
      let ok = false
      while (p < n) {
        const c = source[p]
        if (c === '>') {
          ok = true
          p += 1
          break
        }
        if (c === '<' || c === undefined) break
        if (c === '"' || c === "'") {
          const close = openQuote[c] ? -1 : source.indexOf(c, p + 1)
          if (close === -1) {
            openQuote[c] = true
            break
          }
          p = close + 1
          continue
        }
        p += 1
      }
      if (ok) {
        found.push({ index: i, text: source.slice(i, p), name })
        i = p
        continue
      }
    }
    i += 1
  }
  return found
}

function rawView(source, escapes) {
  const builder = makeBuilder(escapes)
  decodeInto(builder, source, 0, source.length)
  return finish(builder)
}

function asciiLower(char) {
  return String.fromCharCode(char.charCodeAt(0) + 32)
}

function textView(source) {
  const builder = makeBuilder()
  const spoken = []
  let last = 0
  let lower = null
  for (const match of tagMatches(source)) {
    if (match.index < last) continue
    decodeInto(builder, source, last, match.index)
    last = match.index + match.text.length
    if (match.text.startsWith('<!--')) continue
    const code = match.text[1] !== '/' && UNREAD_ELEMENTS.exec(match.name ?? '')
    if (code) {
      lower ??= source.replace(/[A-Z]/g, asciiLower)
      const close = lower.indexOf(`</${code[0].toLowerCase()}`, last)
      last = close === -1 ? source.length : close
      push(builder, SEPARATOR, match.index, false)
      continue
    }
    for (const attribute of match.text.matchAll(TEXT_ATTRIBUTES)) {
      const value = attribute[1] ?? attribute[2] ?? ''
      if (value === '') continue
      const from = match.index + attribute.index + attribute[0].length - value.length - 1
      spoken.push([from, from + value.length])
    }
    const name = match.name?.toLowerCase()
    if (name && INLINE_TAGS.has(name)) continue
    push(builder, name === 'br' ? ' ' : SEPARATOR, match.index, false)
  }
  decodeInto(builder, source, last, source.length)
  for (const [from, to] of spoken) {
    push(builder, SEPARATOR, from, false)
    decodeInto(builder, source, from, to)
  }
  return finish(builder)
}

function finish(builder) {
  return { text: builder.parts.join(''), segments: builder.segments }
}

function sourceOffset(view, position) {
  const segments = view.segments
  let low = 0
  let high = segments.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (segments[middle].view <= position) low = middle
    else high = middle - 1
  }
  const segment = segments[low]
  return segment.exact ? segment.source + (position - segment.view) : segment.source
}

function lineIndex(source) {
  const starts = [0]
  for (let i = 0; i < source.length; i += 1) if (source.charCodeAt(i) === 10) starts.push(i + 1)
  return (offset) => {
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (starts[middle] <= offset) low = middle
      else high = middle - 1
    }
    return low + 1
  }
}

function scanText(source, extension, list) {
  const plain = TEXT_FILES.has(extension) || !EXTENSIONS.has(extension)
  const views = [{ ...rawView(source, ESCAPE_FILES.has(extension)), read: plain }]
  if (MARKUP.has(extension)) views.push({ ...textView(source), read: true })
  const line = lineIndex(source)
  const seen = new Set()
  const hits = []
  for (const view of views) {
    const skip = []
    for (const phrase of list.allowed) {
      for (const match of view.text.matchAll(phrase)) skip.push([match.index, match.index + match[0].length])
    }
    const record = (group, id, position, term) => {
      const offset = sourceOffset(view, position)
      const key = `${group}\u0000${id}\u0000${offset}`
      if (seen.has(key)) return
      seen.add(key)
      hits.push({ offset, line: line(offset), group, term })
    }
    for (const entry of list.entries) {
      if (entry.scope === 'text' && !view.read) continue
      entry.regex.lastIndex = 0
      for (const match of view.text.matchAll(entry.regex)) {
        if (match[0] === '') continue
        const end = match.index + match[0].length
        if (skip.some(([from, to]) => match.index >= from && end <= to)) continue
        record(
          entry.group,
          entry.term,
          match.index,
          entry.kind === 'regex' ? match[0].replace(/\s+/g, ' ') : entry.term
        )
      }
    }
    hashedHits(view, list, skip, record)
  }
  return hits.toSorted((a, b) => a.offset - b.offset)
}

function isListShape(path) {
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'))
    if (Array.isArray(data?.terms) && !data.groups) return data.terms.every((term) => typeof term === 'string')
    const groups = data?.groups
    if (!groups || typeof groups !== 'object' || Array.isArray(groups)) return false
    const bodies = Object.values(groups)
    return bodies.length > 0 && bodies.every((body) => body && Array.isArray(body.terms))
  } catch {
    return false
  }
}

function walk(path, files) {
  const stats = statSync(path)
  if (stats.isFile()) {
    files.push({ path, explicit: true })
    return
  }
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(child, files)
    } else if (entry.isFile() && EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      files.push({ path: child, explicit: false })
    }
  }
}

function parseArguments(argv) {
  const paths = []
  let listPath = null
  let max = 40
  let write = null
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--write-list') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--') || !argv[i + 2] || argv[i + 2].startsWith('--'))
        throw new UsageError('--write-list needs a source file and an output file')
      write = { source: resolve(argv[i + 1]), out: resolve(argv[i + 2]) }
      i += 2
    } else if (argv[i] === '--max') {
      max = Number(argv[i + 1])
      i += 1
      if (!Number.isInteger(max) || max < 1) throw new UsageError('--max needs a positive number')
    } else if (argv[i] === '--list') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new UsageError('--list needs a file')
      listPath = resolve(argv[i + 1])
      i += 1
    } else if (argv[i].startsWith('--')) throw new UsageError(`unknown option ${argv[i]}`)
    else paths.push(resolve(argv[i]))
  }
  if (write) {
    if (paths.length > 0) throw new UsageError('--write-list takes no path to scan')
    return { paths, listPath, max, write }
  }
  if (paths.length === 0) throw new UsageError('give a file or a folder; see --help')
  for (const path of paths) {
    if (!existsSync(path)) throw new UsageError(`${path} does not exist`)
  }
  return { paths, listPath, max, write }
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP)
    return 0
  }
  let options
  let list
  try {
    options = parseArguments(argv)
    if (options.write) {
      writeList(options.write.source, options.write.out)
      loadList(options.write.out)
      out(`check-wording: wrote ${relative(process.cwd(), options.write.out) || options.write.out}`)
      return 0
    }
    options.listPath ??= defaultList()
    if (!options.listPath) {
      out(`check-wording: no list (.tools/${LIST_NAME} or ~/.skribly/${PRIVATE_NAME}); nothing to check, skipped`)
      return 0
    }
    list = loadList(options.listPath)
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    err(`check-wording: ${error.message}`)
    return 2
  }
  const cwd = process.cwd()
  const files = []
  for (const path of options.paths) walk(path, files)
  const unique = [...new Map(files.map((file) => [file.path, file])).values()].toSorted((a, b) =>
    a.path.localeCompare(b.path)
  )
  const lines = []
  const counts = Object.fromEntries(list.groups.map((group) => [group, 0]))
  let hits = 0
  let leaks = 0
  let checked = 0
  for (const file of unique) {
    const name = relative(cwd, file.path) || file.path
    if (LIST_NAMES.has(basename(file.path)) && isListShape(file.path)) {
      leaks += 1
      lines.push(`${name}: the wording list is private and must not be in a public output`)
      continue
    }
    checked += 1
    const extension = extname(file.path).toLowerCase()
    const source = readFileSync(file.path, 'utf8')
    for (const hit of scanText(source, extension, list)) {
      hits += 1
      counts[hit.group] += 1
      lines.push(`${name}:${hit.line}: ${hit.group}: ${hit.term}`)
    }
  }
  if (checked + leaks === 0) {
    out(`check-wording: no files to read under ${options.paths.join(', ')}; an empty output proves nothing`)
    return 1
  }
  for (const line of lines.slice(0, options.max)) out(line)
  if (lines.length > options.max) out(`... and ${lines.length - options.max} more`)
  for (const group of list.groups) out(`check-wording: ${group}: ${counts[group]}`)
  if (leaks > 0) out(`check-wording: leaked lists: ${leaks}`)
  out(`check-wording: ${checked} files checked, ${hits} hits${leaks > 0 ? `, ${leaks} leaked lists` : ''}`)
  return hits + leaks > 0 ? 1 : 0
}

function isEntry() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isEntry()) process.exit(main(process.argv.slice(2)))
