/*
 * check-build.mjs: the "no comments in shipped code" check (rules.md, comments
 * and shipped code). It walks a build output folder and fails on a comment in
 * JS or CSS (the files are tokenised, not grepped, so a "//" or "/*" inside a
 * string, a template, a regular expression or url() does not count), on "<!--"
 * in HTML (and on comments in inline script and style blocks), on any source
 * map (*.map) and on licence files other than third-party-licenses.txt.
 * Usage: node .tools/check-build.mjs <dir>... [--max <n>] [--help]
 * Zero dependencies, Node 26.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'

const HELP = `check-build.mjs: fail when a build output ships comments or source maps.

Usage: node .tools/check-build.mjs <dir>... [--max <n>]

  dir      a build output folder (dist, site/dist, ...)
  --max n  print at most n findings per run (default 40)
  --help   print this text

Fails on: a comment in .js .mjs .cjs or .css (parsed, so strings do not trip it); "<!--" in
.html or .htm, and comments in inline <script> and <style> blocks; any *.map file; a licence
file (LICENSE, *.LICENSE.txt, ...) other than third-party-licenses.txt.
Exit code 0 when the output is clean, 1 when it is not or holds no files, 2 on a usage error.
`

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

const KEYWORDS_BEFORE_REGEX = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'case',
  'do',
  'else',
  'yield',
  'await'
])
const REGEX_AFTER = new Set([
  '',
  '(',
  ',',
  '=',
  ':',
  '[',
  '!',
  '&',
  '|',
  '?',
  '{',
  '}',
  ';',
  '+',
  '-',
  '*',
  '%',
  '<',
  '>',
  '~',
  '^'
])
const isWordChar = (c) => /[A-Za-z0-9_$\u0080-￿]/.test(c)

function lineAt(text, offset) {
  let line = 1
  for (let i = 0; i < offset && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1
  return line
}

function jsComments(source) {
  const found = []
  const templates = []
  let i = 0
  let prev = ''
  const n = source.length
  if (source.startsWith('#!')) while (i < n && source[i] !== '\n') i += 1

  const readTemplate = (from) => {
    let j = from
    while (j < n) {
      const c = source[j]
      if (c === '\\') j += 2
      else if (c === '`') return { next: j + 1, open: false }
      else if (c === '$' && source[j + 1] === '{') return { next: j + 2, open: true }
      else j += 1
    }
    return { next: n, open: false }
  }

  while (i < n) {
    const c = source[i]
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '﻿' || c === ' ' || c === ' ' || c === ' ') {
      i += 1
    } else if (c === '/' && source[i + 1] === '/') {
      found.push(i)
      while (i < n && source[i] !== '\n') i += 1
    } else if (c === '/' && source[i + 1] === '*') {
      found.push(i)
      const end = source.indexOf('*/', i + 2)
      i = end === -1 ? n : end + 2
    } else if (c === '/') {
      const allowed = REGEX_AFTER.has(prev) || KEYWORDS_BEFORE_REGEX.has(prev)
      let j = i + 1
      let closed = false
      if (allowed) {
        let inClass = false
        while (j < n && source[j] !== '\n') {
          const d = source[j]
          if (d === '\\') j += 2
          else if (d === '[') {
            inClass = true
            j += 1
          } else if (d === ']') {
            inClass = false
            j += 1
          } else if (d === '/' && !inClass) {
            closed = true
            break
          } else j += 1
        }
      }
      if (closed) {
        j += 1
        while (j < n && isWordChar(source[j])) j += 1
        i = j
        prev = 'regex'
      } else {
        i += 1
        prev = '/'
      }
    } else if (c === "'" || c === '"') {
      let j = i + 1
      while (j < n && source[j] !== c && source[j] !== '\n') j += source[j] === '\\' ? 2 : 1
      i = j + 1
      prev = 'string'
    } else if (c === '`') {
      const result = readTemplate(i + 1)
      i = result.next
      if (result.open) {
        templates.push(0)
        prev = ''
      } else prev = 'template'
    } else if (c === '{') {
      if (templates.length > 0) templates[templates.length - 1] += 1
      i += 1
      prev = '{'
    } else if (c === '}') {
      if (templates.length > 0 && templates[templates.length - 1] === 0) {
        templates.pop()
        const result = readTemplate(i + 1)
        i = result.next
        if (result.open) {
          templates.push(0)
          prev = ''
        } else prev = 'template'
      } else {
        if (templates.length > 0) templates[templates.length - 1] -= 1
        i += 1
        prev = '}'
      }
    } else if (isWordChar(c) || c === '\\') {
      let j = i + 1
      while (j < n && (isWordChar(source[j]) || source[j] === '\\')) j += 1
      prev = /^\d/.test(source.slice(i, j)) ? 'number' : source.slice(i, j)
      i = j
    } else {
      prev = c
      i += 1
    }
  }
  return found.map((offset) => lineAt(source, offset))
}

function cssComments(source) {
  const found = []
  const n = source.length
  let i = 0
  while (i < n) {
    const c = source[i]
    if (c === '/' && source[i + 1] === '*') {
      found.push(i)
      const end = source.indexOf('*/', i + 2)
      i = end === -1 ? n : end + 2
    } else if (c === "'" || c === '"') {
      let j = i + 1
      while (j < n && source[j] !== c && source[j] !== '\n') j += source[j] === '\\' ? 2 : 1
      i = j + 1
    } else if ((c === 'u' || c === 'U') && /^url\(\s*[^\s'")]/i.test(source.slice(i, i + 12))) {
      const end = source.indexOf(')', i)
      i = end === -1 ? n : end + 1
    } else i += 1
  }
  return found.map((offset) => lineAt(source, offset))
}

const isWord = (c) => c !== undefined && /[A-Za-z0-9_]/.test(c)
const isSpace = (c) => c !== undefined && /\s/.test(c)

function indexOfCI(text, needle, from) {
  const lower = text.toLowerCase()
  return lower.indexOf(needle, from)
}

function closerAfter(text, from, tag) {
  let at = indexOfCI(text, '</', from)
  while (at >= 0) {
    if (text.slice(at + 2, at + 2 + tag.length).toLowerCase() === tag) {
      let p = at + 2 + tag.length
      while (isSpace(text[p])) p += 1
      if (text[p] === '>') return { start: at, end: p + 1 }
    }
    at = indexOfCI(text, '</', at + 1)
  }
  return null
}

function blocks(text, tag) {
  const found = []
  let search = 0
  for (;;) {
    const start = indexOfCI(text, `<${tag}`, search)
    if (start < 0) break
    const after = start + 1 + tag.length
    if (isWord(text[after])) {
      search = start + 1
      continue
    }
    const tagEnd = text.indexOf('>', after)
    if (tagEnd < 0) break
    const close = closerAfter(text, tagEnd + 1, tag)
    if (close === null) break
    found.push({ index: start, attrs: text.slice(after, tagEnd), body: text.slice(tagEnd + 1, close.start), bodyStart: tagEnd + 1 })
    search = close.end
  }
  return found
}
function htmlFindings(source) {
  const found = []
  for (const match of source.matchAll(/<!--/g)) found.push({ line: lineAt(source, match.index), kind: 'HTML comment' })
  for (const block of blocks(source, 'script')) {
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(block.attrs)?.[1]?.toLowerCase() ?? ''
    if (type !== '' && type !== 'module' && !type.includes('javascript')) continue
    const base = block.bodyStart
    for (const line of jsComments(block.body))
      found.push({ line: lineAt(source, base) + line - 1, kind: 'comment in inline script' })
  }
  for (const block of blocks(source, 'style')) {
    const base = block.bodyStart
    for (const line of cssComments(block.body))
      found.push({ line: lineAt(source, base) + line - 1, kind: 'comment in inline style' })
  }
  return found
}

function walk(dir, files) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path, files)
    else if (entry.isFile()) files.push(path)
  }
}

function inspect(file) {
  const name = file.split('/').pop() ?? file
  if (name.endsWith('.map')) return [{ line: 0, kind: 'source map' }]
  if (/(^|[._-])licen[cs]es?([._-]|$)/i.test(name) && name !== 'third-party-licenses.txt')
    return [{ line: 0, kind: 'licence file outside third-party-licenses.txt' }]
  const extension = extname(name).toLowerCase()
  if (['.js', '.mjs', '.cjs'].includes(extension))
    return jsComments(readFileSync(file, 'utf8')).map((line) => ({ line, kind: 'JS comment' }))
  if (extension === '.css')
    return cssComments(readFileSync(file, 'utf8')).map((line) => ({ line, kind: 'CSS comment' }))
  if (['.html', '.htm'].includes(extension)) return htmlFindings(readFileSync(file, 'utf8'))
  return []
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP)
    return 0
  }
  const dirs = []
  let max = 40
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--max') {
      max = Number(argv[i + 1])
      i += 1
      if (!Number.isInteger(max) || max < 1) {
        err('check-build: --max needs a positive number')
        return 2
      }
    } else if (argv[i].startsWith('--')) {
      err(`check-build: unknown option ${argv[i]}`)
      return 2
    } else dirs.push(resolve(argv[i]))
  }
  if (dirs.length === 0) {
    err('check-build: give a build output folder; see --help')
    return 2
  }
  for (const dir of dirs) {
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      err(`check-build: ${dir} is not a folder (run the build first)`)
      return 2
    }
  }
  const cwd = process.cwd()
  const findings = []
  let checked = 0
  for (const dir of dirs) {
    const files = []
    walk(dir, files)
    for (const file of files.toSorted()) {
      checked += 1
      for (const finding of inspect(file)) findings.push({ file: relative(cwd, file), ...finding })
    }
  }
  if (checked === 0) {
    out(`check-build: no files found in ${dirs.join(', ')}; an empty build output proves nothing`)
    return 1
  }
  for (const finding of findings.slice(0, max))
    out(`${finding.file}${finding.line > 0 ? `:${finding.line}` : ''}: ${finding.kind}`)
  if (findings.length > max) out(`... and ${findings.length - max} more`)
  out(`check-build: ${checked} files checked, ${findings.length} findings`)
  return findings.length > 0 ? 1 : 0
}

process.exit(main(process.argv.slice(2)))
