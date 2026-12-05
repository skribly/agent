/*
 * check-standard.mjs: verifies that a repository has the Skribly repository
 * standard: README, AGENTS.md, CLAUDE.md, CHANGELOG.md,
 * SECURITY.md, catalog-info.yaml, .editorconfig, .nvmrc, .docs/TODO.md; the
 * README sections in the order of .docs/reference/readme-template.md in core;
 * and, for a code repository, also .docs/adr, the guard hooks in .tools/hooks,
 * .claude/agents and the uniform npm scripts (setup, check, format, format:check;
 * setup installs the hooks). Two further checks (ADR 0044) are warnings until
 * --strict makes them fail: checkClutter (files nobody needs) and checkRoot (the
 * root entries a kind of repository may have, read from "skribly": { "kind" } in
 * package.json).
 * Inside a git repository --links reads the Markdown files git lists (tracked,
 * plus untracked files that are not ignored), so an ignored folder is never
 * reported; outside one the folder is walked. Windows has no executable bit, so
 * there a hook counts as executable when the git index records it with mode
 * 100755; elsewhere the file system's mode is read.
 * Usage: node .tools/check-standard.mjs [dir] [--docs-only] [--links] [--strict] [--help]
 * Zero dependencies, Node 26.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const HELP = `check-standard.mjs: verify the Skribly repository standard.

Usage: node .tools/check-standard.mjs [dir] [--docs-only] [--links] [--strict]

  dir          the repository folder (default: the current folder)
  --docs-only  check only the files scaffold-repo.mjs writes (README, AGENTS.md,
               CLAUDE.md, CHANGELOG.md, SECURITY.md, catalog-info.yaml, .editorconfig,
               .nvmrc, .docs/TODO.md)
  --links      also fail on a relative Markdown link that does not resolve; inside a
               git repository only the Markdown files git lists are read (tracked, plus
               untracked files that .gitignore does not exclude)
  --strict     fail on the clutter and root-entry findings too; without it they are
               printed as warnings and the exit code does not change
  --help       print this text

Clutter (ADR 0044): .agents/, a .claude/skills/ folder that the generator's lock
.skribly/agent-files.json records (a copy; any other skill folder is hand-written and
passes), GEMINI.md, .skribly/agent-files.json, a .mcp.json with no server.
Root entries: package.json carries "skribly": { "kind": "library" | "app" | "site" | "docs" };
without a package.json the kind is docs. Every root entry (files git lists, or the
folder's entries outside git) must be on the allowlist of that kind; an entry off it is
named. Some names of the old layout stay allowed until the moves of the hygiene plan
(V1, V2) and the merges (M2, M3) land.

README.md must open with a "# Name" line, or with a centred logo block (<p align="center">
holding an image) followed by the name as an <h1> element. There is exactly one top-level
title, and it comes before the first "## " section. The file holds the "## " sections of the README template
in order: Quick start, Features, Part of the Skribly ecosystem, Development, Documentation,
Changelog, Authors (the five names, in order), Licence. A documentation-only repository, as
scaffold-repo.mjs writes it, has no Features and no Changelog and names the ecosystem before
the quick start.

A code repository must also have .docs/adr/, the hooks of .tools/hooks, .claude/agents/
and in package.json the scripts setup (which sets core.hooksPath), check, format and
format:check. The hooks must be executable; on Windows, which has no executable bit, the
git index must record them with mode 100755.
Exit code 0 when the standard holds, 1 when it does not, 2 on a usage error.
`

const DOC_FILES = [
  'README.md',
  'AGENTS.md',
  'CLAUDE.md',
  'CHANGELOG.md',
  'SECURITY.md',
  'catalog-info.yaml',
  '.editorconfig',
  '.nvmrc',
  '.docs/TODO.md'
]
const HOOKS = ['pre-commit', 'commit-msg', 'pre-push', 'pre-merge-commit', 'guard-lib.sh']
const README_SECTIONS = [
  ['quick start', true],
  ['features', false],
  ['part of the skribly ecosystem', true],
  ['development', true],
  ['documentation', true],
  ['changelog', false],
  ['authors', true],
  ['licence', true]
]
const DOCS_ONLY_SECTIONS = [
  ['part of the skribly ecosystem', true],
  ['quick start', true],
  ['development', true],
  ['documentation', true],
  ['authors', true],
  ['licence', true]
]
const AUTHORS = ['Dawid Olko', 'Piotr Smoła', 'Konrad Pluta', 'Michał Pilecki', 'Mateusz Olko']
const SCRIPTS = ['setup', 'check', 'format', 'format:check']
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.astro', '.next'])

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

function isDir(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function isFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function read(path) {
  return readFileSync(path, 'utf8')
}

function checkDocs(dir, problems) {
  for (const name of DOC_FILES) {
    if (!isFile(join(dir, name))) problems.push(`missing file: ${name}`)
  }
  if (isFile(join(dir, 'CLAUDE.md')) && read(join(dir, 'CLAUDE.md')).trim() !== '@AGENTS.md') {
    problems.push('CLAUDE.md must hold exactly one line: @AGENTS.md')
  }
  if (isFile(join(dir, 'AGENTS.md'))) {
    const lines = read(join(dir, 'AGENTS.md')).replace(/\n+$/, '').split('\n').length
    if (lines >= 80) problems.push(`AGENTS.md has ${lines} lines; it must stay under 80`)
  }
  if (isFile(join(dir, 'SECURITY.md')) && !read(join(dir, 'SECURITY.md')).includes('contact@skribly.pl')) {
    problems.push('SECURITY.md must name contact@skribly.pl as the contact')
  }
  if (isFile(join(dir, 'CHANGELOG.md'))) {
    const text = read(join(dir, 'CHANGELOG.md'))
    if (!/^# Changelog\b/m.test(text)) problems.push("CHANGELOG.md must start with the heading '# Changelog'")
    else if (!/^## .+/m.test(text))
      problems.push("CHANGELOG.md needs at least one '## ' section (Unreleased or a version)")
  }
  if (isFile(join(dir, 'catalog-info.yaml'))) {
    const text = read(join(dir, 'catalog-info.yaml'))
    for (const [pattern, label] of [
      [/^apiVersion:\s*backstage\.io\//m, 'apiVersion: backstage.io/...'],
      [/^kind:\s*\S+/m, 'kind'],
      [/^\s+owner:\s*\S+/m, 'spec.owner'],
      [/^\s+lifecycle:\s*\S+/m, 'spec.lifecycle'],
      [/^\s+system:\s*\S+/m, 'spec.system']
    ]) {
      if (!pattern.test(text)) problems.push(`catalog-info.yaml lacks ${label}`)
    }
  }
  if (isFile(join(dir, '.nvmrc')) && !/^\d+/.test(read(join(dir, '.nvmrc')).trim())) {
    problems.push('.nvmrc must hold a Node version such as 26')
  }
}

function checkTitle(text, problems) {
  const opening = text.trimStart()
  const plain = /^# \S/.test(opening)
  const logo = /^<p align="center">(?:(?!<\/p>)[\s\S])*<img\b[^>]*>\s*<\/p>\s*<h1\b/.test(opening)
  if (!plain && !logo) {
    problems.push(
      'README.md must open with a \'# \' title, or with a centred logo block (<p align="center"> with an image) and the name as an <h1> element'
    )
    return
  }
  const titles = [...text.matchAll(/^# \S|<h1[\s>]/gm)]
  if (titles.length !== 1) problems.push(`README.md has ${titles.length} top-level titles; it must have exactly one`)
  const section = text.search(/^## /m)
  if (section >= 0 && titles[0] && titles[0].index > section)
    problems.push("README.md has its title after the first '## ' section; the title comes first")
}

function checkReadme(dir, problems, docsOnly) {
  const file = join(dir, 'README.md')
  if (!isFile(file)) return
  const text = stripCode(read(file))
  checkTitle(text, problems)
  const headings = [...text.matchAll(/^## +(.+?)\s*$/gm)].map((match) => ({
    name: match[1].toLowerCase(),
    index: match.index
  }))
  let last = -1
  for (const [name, docsRequired] of docsOnly ? DOCS_ONLY_SECTIONS : README_SECTIONS) {
    const position = headings.findIndex((heading) => heading.name === name)
    if (position < 0) {
      if (docsRequired || !docsOnly) problems.push(`README.md lacks the section '## ${name}'`)
    } else if (position < last) problems.push(`README.md has '## ${name}' out of order`)
    else last = position
  }
  const authors = headings.findIndex((heading) => heading.name === 'authors')
  if (authors >= 0) {
    const end = headings[authors + 1]?.index ?? text.length
    const body = text.slice(headings[authors].index, end)
    let from = 0
    for (const name of AUTHORS) {
      const at = body.indexOf(name, from)
      if (at < 0) {
        problems.push(`README.md authors must list ${AUTHORS.join(', ')} in that order (stopped at ${name})`)
        break
      }
      from = at + name.length
    }
  }
}

function git(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore']
  })
}

function isExecutable(dir, file, rel) {
  if (process.platform !== 'win32') return (statSync(file).mode & 0o111) !== 0
  try {
    return git(['ls-files', '--stage', '--', rel], dir).startsWith('100755 ')
  } catch {
    return false
  }
}

function checkCode(dir, problems) {
  for (const name of ['.tools', '.claude']) {
    if (!isDir(join(dir, name))) problems.push(`missing folder: ${name}/`)
  }
  for (const name of ['adr', 'how-to', 'reference']) {
    if (!isDir(join(dir, '.docs', name))) problems.push(`missing folder: .docs/${name}/`)
  }
  for (const name of HOOKS) {
    const file = join(dir, '.tools', 'hooks', name)
    if (!isFile(file)) problems.push(`missing hook file: .tools/hooks/${name}`)
    else if (name !== 'guard-lib.sh' && !isExecutable(dir, file, `.tools/hooks/${name}`))
      problems.push(`hook is not executable: .tools/hooks/${name}`)
  }
  if (!isFile(join(dir, '.tools', 'gitleaks.toml'))) problems.push('missing file: .tools/gitleaks.toml')
  const agents = join(dir, '.claude', 'agents')
  if (!isDir(agents)) problems.push('missing folder: .claude/agents/')
  else if (!readdirSync(agents).some((name) => name.endsWith('.md')))
    problems.push('.claude/agents/ holds no role file (*.md)')
  const manifest = join(dir, 'package.json')
  if (isFile(manifest)) {
    let scripts
    try {
      scripts = JSON.parse(read(manifest)).scripts ?? {}
    } catch {
      problems.push('package.json is not valid JSON')
    }
    if (scripts) {
      if (typeof scripts.setup !== 'string' || !scripts.setup.includes('core.hooksPath .tools/hooks')) {
        problems.push('package.json needs a "setup" script that runs: git config core.hooksPath .tools/hooks')
      }
      for (const name of SCRIPTS.filter((script) => script !== 'setup')) {
        if (typeof scripts[name] !== 'string') problems.push(`package.json lacks the "${name}" script`)
      }
    }
  }
}

const KINDS = new Set(['library', 'app', 'site', 'docs'])
const ROOT_SHARED = [
  'README.md',
  'AGENTS.md',
  'CLAUDE.md',
  'CHANGELOG.md',
  'SECURITY.md',
  'LICENSE',
  'CREDITS.md',
  'catalog-info.yaml',
  '.editorconfig',
  '.gitignore',
  '.nvmrc',
  '.docs',
  '.github',
  '.skribly'
]
const ROOT_CODE = [
  'package.json',
  'package-lock.json',
  '.prettierignore',
  '.oxlintrc.json',
  '.tools',
  '.claude',
  'src',
  'test',
  'scripts'
]
// Each name added below holds something the plan's repositories really keep at their root
// (read from .tools/repos.json and the folders of skribly/id, tracker, agent, api and the app template).
const ROOT_KIND = {
  docs: [],
  library: [
    'presets',
    'generated',
    'css',
    'astro',
    'fonts',
    'tokens',
    'site',
    // core ships the platform SQL migrations as package files (migrations/*.sql, exported by package.json)
    'migrations',
    // core holds the compatibility matrix of the release train (release-train.md 9.2)
    'compat.json'
  ],
  app: [
    // the app's own SQL migrations (skribly/id and the template keep them at the root, beside drizzle.config.ts)
    'migrations',
    // generated schema and contract files an app commits (skribly/id, template)
    'generated',
    // the host configuration of an app whose product is an edge server (skribly/api serves nginx/api.conf)
    'nginx',
    // vendored @skribly tarballs until the packages are published to the registry (every Next.js app, the agent, the tracker)
    'vendor',
    // Polish and English language files of an app (tracker, template)
    'lang',
    // browser tests of an app, beside its Playwright config (template)
    'e2e',
    // the local stack file of an app (skribly/id, template); docker-compose.yml below is the older spelling
    'compose.yaml',
    // the architecture boundary rules (mechanism 8), synced from core with the dependency-cruiser hook
    '.dependency-cruiser.cjs',
    // the migration linter configuration of an app with a database
    '.squawk.toml',
    // line-ending and diff rules of a repository with binary or generated files (tracker, agent)
    '.gitattributes',
    'app',
    'build',
    'resources',
    'public',
    'drizzle',
    'Dockerfile',
    'docker-compose.yml',
    '.dockerignore',
    '.env.example',
    'electron-builder.yml'
  ],
  site: ['vendor', 'public']
}
// Names of the old layout, allowed until the plan's moves and merges land (V1, V2, M2, M3, T1).
const ROOT_PENDING = {
  library: [
    'oxlint',
    'prettier',
    'tsconfig',
    'schema',
    'openapi',
    'gallery',
    '.changeset',
    '.prettierrc.json',
    'VERSION'
  ],
  app: ['.prettierrc.json', 'VERSION'],
  site: ['.prettierrc.json', 'VERSION'],
  docs: []
}
const ROOT_PENDING_ALL = ['.cursor', '.mcp.json']
const ROOT_CONFIG = /^(?:tsconfig(?:\.[\w-]+)?\.json|[\w-]+\.config\.(?:ts|mts|cts|js|mjs|cjs))$/

function readKind(dir) {
  const manifest = join(dir, 'package.json')
  if (!isFile(manifest)) return { kind: 'docs' }
  try {
    const kind = JSON.parse(read(manifest)).skribly?.kind
    return kind === undefined ? { missing: true } : { kind }
  } catch {
    return { invalid: true }
  }
}

function rootEntries(dir) {
  const listed = gitListing(dir)
  if (listed !== null) return [...new Set(listed.map((name) => name.split('/')[0]))]
  return readdirSync(dir).filter((name) => !SKIP_DIRS.has(name))
}

function checkClutter(dir, advice) {
  if (existsSync(join(dir, '.agents'))) advice.push('clutter: .agents/ is not kept (ADR 0044)')
  if (existsSync(join(dir, 'GEMINI.md'))) advice.push('clutter: GEMINI.md is not kept (ADR 0044)')
  const lock = join(dir, '.skribly', 'agent-files.json')
  if (isFile(lock)) {
    advice.push('clutter: .skribly/agent-files.json is not kept (ADR 0044)')
    let recorded = []
    try {
      recorded = Object.keys(JSON.parse(read(lock)).files ?? {})
    } catch {
      advice.push('clutter: .skribly/agent-files.json is not valid JSON')
    }
    for (const name of recorded) {
      if (/^\.claude\/skills\/[^/]+$/.test(name) && existsSync(join(dir, name)))
        advice.push(`clutter: ${name}/ is a generated skill copy (ADR 0044)`)
    }
  }
  const mcp = join(dir, '.mcp.json')
  if (isFile(mcp)) {
    let servers = 0
    try {
      servers = Object.keys(JSON.parse(read(mcp)).mcpServers ?? {}).length
    } catch {
      advice.push('clutter: .mcp.json is not valid JSON')
    }
    if (servers === 0) advice.push('clutter: .mcp.json lists no server (ADR 0044)')
  }
}

function checkRoot(dir, advice) {
  const found = readKind(dir)
  if (found.invalid) return
  if (found.missing) {
    advice.push('root: package.json has no "skribly": { "kind": ... } key (library, app, site or docs)')
    return
  }
  const kind = found.kind
  if (!KINDS.has(kind)) {
    advice.push(`root: package.json names the unknown kind "${kind}" (library, app, site or docs)`)
    return
  }
  const allowed = new Set([
    ...ROOT_SHARED,
    ...(kind === 'docs' ? [] : ROOT_CODE),
    ...ROOT_KIND[kind],
    ...ROOT_PENDING[kind],
    ...ROOT_PENDING_ALL
  ])
  for (const name of rootEntries(dir).toSorted()) {
    if (!allowed.has(name) && !(kind !== 'docs' && ROOT_CONFIG.test(name)))
      advice.push(`root: ${name} is not on the allowlist of a ${kind} repository`)
  }
}

function walkMarkdown(dir, found) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walkMarkdown(join(dir, entry.name), found)
    } else if (entry.isFile() && entry.name.endsWith('.md')) found.push(join(dir, entry.name))
  }
}

function gitListing(dir) {
  try {
    if (git(['rev-parse', '--is-inside-work-tree'], dir).trim() !== 'true') return null
    return git(['ls-files', '-co', '--exclude-standard', '-z'], dir).split('\0').filter(Boolean)
  } catch {
    return null
  }
}

function markdownFiles(dir, found) {
  const listed = gitListing(dir)
  if (listed === null) {
    walkMarkdown(dir, found)
    return
  }
  for (const name of listed) {
    const parts = name.split('/')
    const file = join(dir, ...parts)
    if (name.endsWith('.md') && !parts.some((part) => SKIP_DIRS.has(part)) && isFile(file)) found.push(file)
  }
}

function stripCode(text) {
  return text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '').replace(/`[^`\n]*`/g, '')
}

function checkLinks(dir, problems) {
  const files = []
  markdownFiles(dir, files)
  for (const file of files) {
    const text = stripCode(read(file))
    for (const match of text.matchAll(/\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      const target = match[1]
      if (/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(target)) continue
      const path = decodeURIComponent(target.split('#')[0].split('?')[0])
      if (path === '') continue
      if (!existsSync(resolve(dirname(file), path))) problems.push(`broken link in ${relative(dir, file)}: ${target}`)
    }
  }
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP)
    return 0
  }
  const known = new Set(['--docs-only', '--links', '--strict'])
  const unknown = argv.find((arg) => arg.startsWith('--') && !known.has(arg))
  if (unknown) {
    err(`check-standard: unknown option ${unknown}`)
    return 2
  }
  const dir = resolve(argv.find((arg) => !arg.startsWith('--')) ?? '.')
  if (!isDir(dir)) {
    err(`check-standard: ${dir} is not a folder`)
    return 2
  }
  const docsOnly = argv.includes('--docs-only')
  const problems = []
  checkDocs(dir, problems)
  checkReadme(dir, problems, docsOnly)
  if (!docsOnly) checkCode(dir, problems)
  if (argv.includes('--links')) checkLinks(dir, problems)
  const advice = []
  checkClutter(dir, advice)
  checkRoot(dir, advice)
  const strict = argv.includes('--strict')
  if (strict) problems.push(...advice)
  for (const problem of problems) out(`standard: ${problem}`)
  if (!strict) for (const warning of advice) out(`standard: warning: ${warning}`)
  const note = !strict && advice.length > 0 ? ` and ${advice.length} warnings (--strict makes them fail)` : ''
  out(`check-standard: ${dir} (${docsOnly ? 'docs only' : 'code repository'}) has ${problems.length} problems${note}`)
  return problems.length > 0 ? 1 : 0
}

process.exit(main(process.argv.slice(2)))
