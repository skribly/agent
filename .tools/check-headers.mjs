/*
 * check-headers.mjs: lists source files (.ts, .tsx, .mjs, .astro, .css) whose
 * first non-empty line does not open a block comment, the "what this file is
 * for" header every Skribly source file carries. A leading shebang line is
 * skipped; in an .astro file the opening "---" fence is skipped. Inside a git
 * repository the files come from git (tracked files and untracked files that
 * are not ignored), so nothing git ignores is reported; outside one the folder
 * is walked. The folder skip list applies to both.
 * Usage: node .tools/check-headers.mjs [folder...] [--changed] [--staged] [--base <ref>]
 * Zero dependencies, Node 26.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, extname, join, relative, resolve, sep } from 'node:path'

const EXTENSIONS = new Set(['.ts', '.tsx', '.mjs', '.astro', '.css'])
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
  // build output of other tools: Electron (out, release), Vite and Vercel caches, test reports, Storybook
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
  'test-results'
])
const SKIP_PATHS = [
  ['.claude', 'skills'],
  ['.agents', 'skills']
]

const HELP = `check-headers.mjs: list source files without a header block comment.

Usage: node .tools/check-headers.mjs [folder...] [--changed] [--staged] [--base <ref>]

  folder...    limit the walk to these folders (default: the current folder)
  --changed    check only files changed against the base (committed, staged and
               unstaged), instead of walking every file
  --staged     check only the staged files, read from the index (what a commit
               would contain); used by the pre-commit hook
  --base <ref> the base of --changed (default: origin/main, else the main of any
               remote, else HEAD)
  --help       print this text

Inside a git repository the files are the ones git lists (tracked, plus untracked
files that .gitignore does not exclude: git ls-files -co --exclude-standard), so an
ignored folder such as release/, out/ or a vendor/ left on disk is never reported.
Outside a repository the folder is walked.
Checked: .ts .tsx .mjs .astro .css; skipped: .d.ts, .min.*, and folders whose files are
written somewhere else or generated: node_modules, dist, build, out, release, vendor, .react-router, the caches and reports
of Vite, Vercel, Playwright and Storybook, and
the installed skill copies .claude/skills and .agents/skills (those two are paths: a
folder called skills anywhere else is still checked).
Exit code 0 when every file has a header, 1 when a file lacks one, 2 on a usage error.
`

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
}

function commitOf(ref, cwd) {
  try {
    return git(['rev-parse', '--verify', '-q', `${ref}^{commit}`], cwd).trim()
  } catch {
    return null
  }
}

function resolveBase(cwd, explicit) {
  if (explicit) return commitOf(explicit, cwd) ? explicit : null
  if (commitOf('origin/main', cwd)) return 'origin/main'
  let remotes = []
  try {
    remotes = git(['for-each-ref', '--format=%(refname)', 'refs/remotes/*/main'], cwd).split('\n').filter(Boolean)
  } catch {
    remotes = []
  }
  if (remotes[0]) return remotes[0]
  return commitOf('HEAD', cwd) ? 'HEAD' : ''
}

function hasHeader(text, extension) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  let index = 0
  const next = () => {
    while (index < lines.length && lines[index].trim() === '') index += 1
    return index < lines.length ? lines[index].trim() : null
  }
  let line = next()
  if (line !== null && line.startsWith('#!') && extension === '.mjs') {
    index += 1
    line = next()
  }
  if (line !== null && line === '---' && extension === '.astro') {
    index += 1
    line = next()
  }
  return line !== null && line.startsWith('/*')
}

function isSource(file) {
  const name = file.split(sep).pop() ?? file
  if (name.endsWith('.d.ts') || name.includes('.min.')) return false
  return EXTENSIONS.has(extname(name))
}

function isSkipped(parts) {
  if (parts.some((part) => SKIP_DIRS.has(part))) return true
  return parts.some((part, at) => SKIP_PATHS.some(([parent, name]) => part === parent && parts[at + 1] === name))
}

function walk(dir, found) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const path = join(dir, entry.name)
      if (!SKIP_DIRS.has(entry.name) && !isSkipped([basename(dir), entry.name])) walk(path, found)
    } else if (entry.isFile() && isSource(entry.name)) {
      found.push(join(dir, entry.name))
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

function gitListing(root) {
  try {
    if (git(['rev-parse', '--is-inside-work-tree'], root).trim() !== 'true') return null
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

function collect(root, found) {
  const listed = gitListing(root)
  if (listed === null) {
    walk(root, found)
    return
  }
  for (const name of listed) {
    const parts = name.split('/')
    const file = join(root, ...parts)
    if (!isSkipped(parts) && isSource(parts[parts.length - 1]) && isRegularFile(file)) found.push(file)
  }
}

function changedFiles(cwd, explicitBase) {
  const base = resolveBase(cwd, explicitBase)
  if (base === null) {
    err(`check-headers: base ${explicitBase} does not exist`)
    process.exit(2)
  }
  let names
  if (base === '') {
    names = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '--relative'], cwd)
  } else {
    let from = base
    try {
      from = git(['merge-base', base, 'HEAD'], cwd).trim() || base
    } catch {
      from = base
    }
    names = git(['diff', '--name-only', '--diff-filter=ACMR', '--relative', from], cwd)
  }
  return names
    .split('\n')
    .filter(Boolean)
    .map((name) => resolve(cwd, name))
}

function stagedNames(cwd) {
  return new Set(
    git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '--relative'], cwd)
      .split('\n')
      .filter(Boolean)
      .map((name) => resolve(cwd, name))
  )
}

function contentOf(file, cwd, staged) {
  if (staged.has(file)) {
    try {
      return git(['show', `:./${relative(cwd, file).split(sep).join('/')}`], cwd)
    } catch {
      return readFileSync(file, 'utf8')
    }
  }
  return readFileSync(file, 'utf8')
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP)
    return 0
  }
  const folders = []
  let changed = false
  let stagedOnly = false
  let base = ''
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--changed') changed = true
    else if (arg === '--staged') stagedOnly = true
    else if (arg === '--base') {
      base = argv[i + 1] ?? ''
      i += 1
      if (!base) {
        err('check-headers: --base needs a ref')
        return 2
      }
    } else if (arg.startsWith('--')) {
      err(`check-headers: unknown option ${arg}`)
      return 2
    } else folders.push(resolve(arg))
  }
  const cwd = process.cwd()
  const roots = folders.length > 0 ? folders : [cwd]
  for (const root of roots) {
    try {
      if (!statSync(root).isDirectory()) throw new Error('not a folder')
    } catch {
      err(`check-headers: ${root} is not a folder`)
      return 2
    }
  }
  let files = []
  const staged = changed || stagedOnly ? stagedNames(cwd) : new Set()
  if (changed || stagedOnly) {
    const inside = (file) => roots.some((root) => file === root || file.startsWith(root + sep))
    files = (stagedOnly ? [...staged] : [...new Set([...changedFiles(cwd, base), ...staged])])
      .filter((file) => isSource(file) && inside(file))
      .filter((file) => {
        try {
          return statSync(file).isFile()
        } catch {
          return false
        }
      })
      .filter((file) => !isSkipped(relative(cwd, file).split(sep)))
  } else {
    for (const root of roots) collect(root, files)
  }
  const missing = []
  for (const file of files) {
    if (!hasHeader(contentOf(file, cwd, staged), extname(file))) missing.push(relative(cwd, file))
  }
  missing.sort()
  for (const file of missing) out(`missing header: ${file}`)
  out(`check-headers: ${files.length} files checked, ${missing.length} without a header`)
  return missing.length > 0 ? 1 : 0
}

process.exit(main(process.argv.slice(2)))
