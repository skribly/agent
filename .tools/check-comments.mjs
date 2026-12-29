/*
 * check-comments.mjs: the comment rule of rules.md, section 3 ("Comments and
 * shipped code"): one multi-line English block at the top of a file says what
 * the file is for, and it is the only comment. This check lists every comment
 * outside that header block in TS, TSX, JS, JSX, MJS, CJS, CSS, Astro, PHP and
 * shell files (by extension, or an extensionless file with a shell shebang).
 * Strings, template literals, regular expressions, heredocs and URLs are not
 * comments. Allowed anywhere: licence headers (/*!, @license, @preserve, SPDX)
 * and the directives a tool reads (@ts-expect-error, eslint, oxlint, prettier,
 * stylelint, coverage, bundler and JSX pragmas, shellcheck, phpcs, a JSDoc
 * @type or @satisfies cast). Inside a git repository the files come from git
 * (tracked and untracked but not ignored); outside one the folder is walked.
 * Generated folders and the files .tools/synced-from.json lists are skipped:
 * a generator and core are where those comments are fixed.
 * --report prints the same list and always exits 0: it is how a repository
 * wires the check into npm run check until its cleanup is done.
 * Usage: node .tools/check-comments.mjs [folder...] [--report] [--count] [--verbose] [--json] [--help]
 * Zero dependencies, Node 26.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, extname, join, relative, resolve, sep } from 'node:path'

const SCRIPT_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'])
const SHELL_EXTENSIONS = new Set(['.sh', '.bash', '.zsh'])
const SHELL_SHEBANG = /^#!\s*\/(?:usr\/)?bin\/(?:env\s+)?(?:ba|z|da)?sh\b/
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.astro',
  '.next',
  '.turbo',
  '.output',
  '.wrangler',
  'vendor',
  '.react-router',
  'out',
  'release',
  '.vite',
  '.vercel',
  '.cache',
  '.parcel-cache',
  '.svelte-kit',
  '.nuxt',
  'storybook-static',
  'playwright-report',
  'test-results',
  'generated'
])
const SKIP_PATHS = [
  ['.claude', 'skills'],
  ['.agents', 'skills']
]
const REGEX_BEFORE = new Set('(,=:[!&|?{};+-*%>~^')
const REGEX_KEYWORDS = new Set([
  'return',
  'typeof',
  'case',
  'do',
  'else',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'yield',
  'await',
  'instanceof'
])
const LICENCE = /^!|@license\b|@preserve\b|SPDX-License-Identifier|\bCopyright\s+(?:\(c\)|©)/i
const DIRECTIVE = new RegExp(
  '^(?:' +
    [
      '@ts-(?:expect-error|ignore|nocheck|check)\\b',
      '\\/\\s*<(?:reference|amd-module)\\b',
      '(?:eslint|oxlint|stylelint)(?:-disable|-enable|\\b)',
      'prettier-ignore\\b',
      'biome-ignore\\b',
      'deno-lint-ignore\\b',
      '(?:c8|v8|istanbul) ignore\\b',
      '@vite-ignore\\b',
      'webpack[A-Z]\\w*:',
      '[@#]__(?:PURE|NO_SIDE_EFFECTS)__',
      '@jsx(?:ImportSource|Runtime|Frag)?\\b',
      '@vitest-environment\\b',
      '@refresh\\b',
      'global\\s',
      'shellcheck\\s',
      'phpcs:',
      '@phpstan-',
      '@psalm-',
      '@codeCoverageIgnore',
      '@type\\s*\\{',
      '@satisfies\\s*\\{'
    ].join('|') +
    ')'
)

const HELP = `check-comments.mjs: list comments outside the header block of each source file.

Usage: node .tools/check-comments.mjs [folder...] [--report] [--count] [--verbose] [--json]

  folder...   limit the walk to these folders (default: the current folder)
  --report    print the findings but always exit 0 (wired into npm run check as a
              warning until the repository's cleanup is done)
  --count     print one line only: "<files> files, <comments> comments"
  --verbose   print every comment with its line and first words
  --json      print the findings as JSON
  --help      print this text

Rule (rules.md, section 3): one multi-line block comment in English at the top of each
file, saying what the file is for, is the only comment. A shebang, the PHP opening tag and
the opening "---" of an Astro file may come before it; in a shell file the header is the
run of "#" lines at the top.
Checked: .ts .tsx .mts .cts .js .jsx .mjs .cjs .css .astro .php .sh .bash .zsh and
extensionless files with a shell shebang; skipped: .d.ts, .min.*, and the folders
check-headers skips (node_modules, dist, build, out, release, vendor, caches, reports,
.claude/skills, .agents/skills), every folder named generated, and the files that
.tools/synced-from.json lists (they come from core and are checked there).
Allowed outside the header: licence headers (/*!, @license, @preserve, SPDX) and tool
directives (@ts-expect-error, @ts-ignore, /// <reference>, eslint, oxlint, stylelint,
prettier-ignore, coverage ignores, @vite-ignore, webpack hints, __PURE__, JSX pragmas,
@vitest-environment, shellcheck, phpcs, @phpstan, a JSDoc @type or @satisfies cast).
Exit code 0 when no comment is found (or with --report), 1 when one is, 2 on a usage error.
`

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

function kindOf(name, firstLine) {
  if (name.endsWith('.d.ts') || name.includes('.min.')) return null
  if (name.endsWith('.blade.php')) return 'blade'
  const extension = extname(name)
  if (SCRIPT_EXTENSIONS.has(extension)) return 'script'
  if (extension === '.css') return 'css'
  if (extension === '.astro') return 'astro'
  if (extension === '.php') return 'php'
  if (SHELL_EXTENSIONS.has(extension)) return 'shell'
  if (extension === '' && firstLine !== undefined && SHELL_SHEBANG.test(firstLine())) return 'shell'
  return null
}

function allowed(body) {
  const text = body
    .replace(/^\*+/, '')
    .replace(/^\s*\*?\s*/, '')
    .trim()
  return LICENCE.test(body.trimStart()) || DIRECTIVE.test(text)
}

class Found {
  constructor(text) {
    this.text = text
    this.comments = []
    this.lineStarts = [0]
    for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') this.lineStarts.push(i + 1)
  }

  lineOf(index) {
    let low = 0
    let high = this.lineStarts.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (this.lineStarts[middle] <= index) low = middle
      else high = middle - 1
    }
    return low + 1
  }

  add(start, end, body) {
    this.comments.push({ start, end, line: this.lineOf(start), body })
  }
}

function previousSignificant(text, from) {
  let at = from - 1
  while (at >= 0 && /\s/.test(text[at])) at -= 1
  if (at < 0) return { char: '', word: '' }
  let word = ''
  let back = at
  while (back >= 0 && /[A-Za-z_$]/.test(text[back])) {
    word = text[back] + word
    back -= 1
  }
  return { char: text[at], word }
}

function scanScript(found, from, to, options = {}) {
  const { text } = found
  const { php = false, stopAt = null } = options
  const braces = []
  let i = from
  while (i < to) {
    if (stopAt !== null && text.startsWith(stopAt, i)) return i
    const c = text[i]
    const n = text[i + 1]
    if (c === '/' && n === '/') {
      const end = text.indexOf('\n', i)
      const stop = end === -1 || end > to ? to : end
      const before = text[i - 1]
      if (before === ':' && /[A-Za-z]/.test(text[i - 2] ?? '')) {
        i = stop
        continue
      }
      let body = text.slice(i + 2, stop)
      if (php && body.includes('?>')) body = body.slice(0, body.indexOf('?>'))
      found.add(i, i + 2 + body.length, body)
      i += 2 + body.length
      continue
    }
    if (c === '/' && n === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 || end + 2 > to ? to : end + 2
      found.add(i, stop, text.slice(i + 2, Math.max(i + 2, stop - 2)))
      i = stop
      continue
    }
    if (php && c === '#' && n !== '[') {
      const end = text.indexOf('\n', i)
      const stop = end === -1 || end > to ? to : end
      found.add(i, stop, text.slice(i + 1, stop))
      i = stop
      continue
    }
    if (php && c === '<' && text.startsWith('<<<', i)) {
      const match = text.slice(i, i + 80).match(/^<<<\s*(["']?)([A-Za-z_]\w*)\1\r?\n/)
      if (match) {
        const close = new RegExp(`\\n[ \\t]*${match[2]}\\b`)
        const rest = text.slice(i + match[0].length - 1, to)
        const hit = rest.search(close)
        i = hit === -1 ? to : i + match[0].length - 1 + hit + 1 + match[2].length
        continue
      }
    }
    if (c === "'" || c === '"') {
      i += 1
      while (i < to && text[i] !== c) {
        if (text[i] === '\\') i += 1
        else if (text[i] === '\n' && !php) break
        i += 1
      }
      i += 1
      continue
    }
    if (c === '`' && !php) {
      i = skipTemplate(found, i + 1, to)
      continue
    }
    if (c === '{') {
      braces.push('{')
      i += 1
      continue
    }
    if (c === '}') {
      if (braces.length === 0 && options.inTemplate) return i + 1
      braces.pop()
      i += 1
      continue
    }
    if (c === '/' && !php) {
      const { char, word } = previousSignificant(text, i)
      const regex = char === '' || REGEX_BEFORE.has(char) || (word !== '' && REGEX_KEYWORDS.has(word))
      if (regex && char !== ')' && char !== ']') {
        i += 1
        let inClass = false
        while (i < to && text[i] !== '\n') {
          if (text[i] === '\\') i += 1
          else if (text[i] === '[') inClass = true
          else if (text[i] === ']') inClass = false
          else if (text[i] === '/' && !inClass) break
          i += 1
        }
        i += 1
        continue
      }
    }
    i += 1
  }
  return to
}

function skipTemplate(found, from, to) {
  const { text } = found
  let i = from
  while (i < to) {
    const c = text[i]
    if (c === '\\') {
      i += 2
      continue
    }
    if (c === '`') return i + 1
    if (c === '$' && text[i + 1] === '{') {
      i = scanScript(found, i + 2, to, { inTemplate: true })
      continue
    }
    i += 1
  }
  return to
}

function scanCss(found, from, to) {
  const { text } = found
  let i = from
  while (i < to) {
    const c = text[i]
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 || end + 2 > to ? to : end + 2
      found.add(i, stop, text.slice(i + 2, Math.max(i + 2, stop - 2)))
      i = stop
      continue
    }
    if (c === "'" || c === '"') {
      i += 1
      while (i < to && text[i] !== c && text[i] !== '\n') {
        if (text[i] === '\\') i += 1
        i += 1
      }
      i += 1
      continue
    }
    i += 1
  }
}

function asciiLower(char) {
  return String.fromCharCode(char.charCodeAt(0) + 32)
}

function scanMarkup(found, from, to, blade = false) {
  const { text } = found
  let i = from
  while (i < to) {
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4)
      const stop = end === -1 ? to : end + 3
      found.add(i, stop, text.slice(i + 4, Math.max(i + 4, stop - 3)))
      i = stop
      continue
    }
    if (blade && text.startsWith('{{--', i)) {
      const end = text.indexOf('--}}', i + 4)
      const stop = end === -1 ? to : end + 4
      found.add(i, stop, text.slice(i + 4, Math.max(i + 4, stop - 4)))
      i = stop
      continue
    }
    if (blade && (text.startsWith('<?php', i) || text.startsWith('<?=', i))) {
      i = scanScript(found, i + (text.startsWith('<?php', i) ? 5 : 3), to, { php: true, stopAt: '?>' })
      continue
    }
    const element = text.slice(i, i + 8).match(/^<(script|style)\b/i)
    if (element) {
      const open = text.indexOf('>', i)
      if (open === -1) return
      found.lower ??= text.replace(/[A-Z]/g, asciiLower)
      const close = found.lower.indexOf(`</${element[1].toLowerCase()}`, open)
      const stop = close === -1 ? to : close
      if (element[1].toLowerCase() === 'script') scanScript(found, open + 1, stop)
      else scanCss(found, open + 1, stop)
      i = stop + 2
      continue
    }
    if (!blade && text[i] === '{') {
      i = scanScript(found, i + 1, to, { inTemplate: true })
      continue
    }
    i += 1
  }
}

function scanPhp(found, text) {
  let i = 0
  while (i < text.length) {
    const open = text.slice(i).search(/<\?(?:php\b|=)/)
    if (open === -1) {
      scanMarkup(found, i, text.length)
      return
    }
    scanMarkup(found, i, i + open)
    const start = i + open + (text.startsWith('<?php', i + open) ? 5 : 3)
    const stop = scanScript(found, start, text.length, { php: true, stopAt: '?>' })
    i = stop + 2
  }
}

function scanShell(found, text) {
  const lines = text.split('\n')
  let offset = 0
  let quote = ''
  let heredoc = null
  for (let number = 0; number < lines.length; number += 1) {
    const line = lines[number]
    if (heredoc) {
      if ((heredoc.strip ? line.replace(/^\t+/, '') : line) === heredoc.word) heredoc = null
      offset += line.length + 1
      continue
    }
    if (number === 0 && line.startsWith('#!')) {
      offset += line.length + 1
      continue
    }
    for (let i = 0; i < line.length; i += 1) {
      const c = line[i]
      if (quote) {
        if (c === '\\' && quote !== "'") i += 1
        else if (c === quote) quote = ''
        continue
      }
      if (c === '\\') {
        i += 1
        continue
      }
      if (c === "'" || c === '"' || c === '`') {
        quote = c
        continue
      }
      if (c === '<' && line[i + 1] === '<' && line[i + 2] !== '<') {
        const match = line.slice(i + 2).match(/^(-?)\s*(["']?)([A-Za-z_][\w-]*)\2/)
        if (match) heredoc = { word: match[3], strip: match[1] === '-' }
      }
      if (c === '#' && (i === 0 || /[\s;|&(]/.test(line[i - 1]))) {
        found.add(offset + i, offset + line.length, line.slice(i + 1))
        break
      }
    }
    offset += line.length + 1
  }
}

function astroPreamble(preamble) {
  const text = preamble.trimStart()
  if (text === '') return true
  if (!text.startsWith('---')) return false
  let index = 3
  while (text[index] === ' ' || text[index] === '\t') index += 1
  if (text[index] === '\r') index += 1
  if (text[index] !== '\n') return false
  return text.slice(index + 1).trim() === ''
}

function headerEnd(found, kind) {
  const { text, comments } = found
  const first = comments[0]
  if (!first) return -1
  let lead = 0
  if (text.charCodeAt(0) === 0xfeff) lead = 1
  const preamble = text.slice(lead, first.start)
  const allowedLead =
    kind === 'php' ? /^\s*<\?php\s*$/ : /^(?:#![^\n]*\n)?\s*$/
  if (!(kind === 'astro' ? astroPreamble(preamble) : allowedLead.test(preamble))) return -1
  if (kind !== 'shell' && !/^(?:\/\*|<!--|\{\{--)/.test(text.slice(first.start, first.start + 4))) return -1
  if (kind === 'shell') {
    let index = 0
    while (index + 1 < comments.length && comments[index + 1].line === comments[index].line + 1) {
      const between = text.slice(comments[index].end, comments[index + 1].start)
      if (!/^\s*$/.test(between)) break
      index += 1
    }
    return index
  }
  return 0
}

function commentsOf(text, kind) {
  const found = new Found(text)
  if (kind === 'script') scanScript(found, 0, text.length)
  else if (kind === 'css') scanCss(found, 0, text.length)
  else if (kind === 'php') scanPhp(found, text)
  else if (kind === 'blade') scanMarkup(found, 0, text.length, true)
  else if (kind === 'shell') scanShell(found, text)
  else if (kind === 'astro') {
    const fence = text.match(/^﻿?\s*---[ \t]*\r?\n/)
    if (fence) {
      const close = text.indexOf('\n---', fence[0].length - 1)
      const stop = close === -1 ? text.length : close
      scanScript(found, fence[0].length, stop)
      scanMarkup(found, close === -1 ? text.length : close + 4, text.length)
    } else scanMarkup(found, 0, text.length)
  }
  found.comments.sort((a, b) => a.start - b.start)
  const last = headerEnd(found, kind)
  return found.comments.slice(last + 1).filter((comment) => !allowed(comment.body))
}

function isSkipped(parts) {
  if (parts.some((part) => SKIP_DIRS.has(part))) return true
  return parts.some((part, at) => SKIP_PATHS.some(([parent, name]) => part === parent && parts[at + 1] === name))
}

function firstLineReader(file) {
  return () => {
    try {
      return readFileSync(file, 'utf8').slice(0, 200).split('\n')[0]
    } catch {
      return ''
    }
  }
}

function isRegularFile(file) {
  try {
    return statSync(file).isFile()
  } catch {
    return false
  }
}

function walk(dir, found) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && !isSkipped([basename(dir), entry.name])) walk(path, found)
    } else if (entry.isFile()) {
      const kind = kindOf(entry.name, firstLineReader(path))
      if (kind) found.push({ file: path, kind })
    }
  }
}

function gitListing(root) {
  try {
    const inside = execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
    if (inside !== 'true') return null
    return execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore']
    })
      .split('\0')
      .filter(Boolean)
  } catch {
    return null
  }
}

function syncedFiles(root) {
  try {
    const record = JSON.parse(readFileSync(join(root, '.tools', 'synced-from.json'), 'utf8'))
    return new Set(Array.isArray(record.files) ? record.files : [])
  } catch {
    return new Set()
  }
}

function collect(root) {
  const found = []
  const synced = syncedFiles(root)
  const listed = gitListing(root)
  if (listed === null) {
    walk(root, found)
    return found.filter(({ file }) => !synced.has(relative(root, file).split(sep).join('/')))
  }
  for (const name of listed) {
    const parts = name.split('/')
    if (isSkipped(parts) || synced.has(name)) continue
    const file = join(root, ...parts)
    const kind = kindOf(parts[parts.length - 1], firstLineReader(file))
    if (kind && isRegularFile(file)) found.push({ file, kind })
  }
  return found
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP)
    return 0
  }
  const folders = []
  const flags = new Set()
  for (const arg of argv) {
    if (['--report', '--count', '--verbose', '--json'].includes(arg)) flags.add(arg)
    else if (arg.startsWith('--')) {
      err(`check-comments: unknown option ${arg}; see --help`)
      return 2
    } else folders.push(resolve(arg))
  }
  const cwd = process.cwd()
  const roots = folders.length > 0 ? folders : [cwd]
  for (const root of roots) {
    try {
      if (!statSync(root).isDirectory()) throw new Error('not a folder')
    } catch {
      err(`check-comments: ${root} is not a folder`)
      return 2
    }
  }
  const results = []
  for (const root of roots) {
    for (const { file, kind } of collect(root)) {
      let text
      try {
        text = readFileSync(file, 'utf8')
      } catch {
        continue
      }
      const comments = commentsOf(text, kind)
      if (comments.length > 0) results.push({ file: relative(cwd, file).split(sep).join('/'), comments })
    }
  }
  results.sort((a, b) => a.file.localeCompare(b.file))
  const total = results.reduce((sum, entry) => sum + entry.comments.length, 0)
  if (flags.has('--json')) {
    const shaped = results.map((entry) => ({
      file: entry.file,
      lines: entry.comments.map((comment) => comment.line)
    }))
    out(JSON.stringify({ files: results.length, comments: total, results: shaped }, null, 2))
  } else if (flags.has('--count')) {
    out(`${results.length} files, ${total} comments`)
  } else {
    for (const entry of results) {
      if (flags.has('--verbose')) {
        for (const comment of entry.comments) {
          const words = comment.body.replace(/\s+/g, ' ').trim().slice(0, 70)
          out(`${entry.file}:${comment.line}: ${words}`)
        }
      } else {
        const lines = entry.comments.map((comment) => comment.line)
        const shown = lines.length > 8 ? `${lines.slice(0, 8).join(', ')}, …` : lines.join(', ')
        out(`${entry.file}: ${lines.length} (line ${shown})`)
      }
    }
    if (total === 0) out('check-comments: no comment outside a header block.')
    else
      out(
        `check-comments: ${total} comment${total === 1 ? '' : 's'} outside the header block in ${results.length} file${results.length === 1 ? '' : 's'}${flags.has('--report') ? ' (report only)' : ''}.`
      )
  }
  if (flags.has('--report')) return 0
  return total === 0 ? 0 : 1
}

process.exit(main(process.argv.slice(2)))
