/*
 * check-standard.mjs: verifies that a repository has the Skribly repository
 * standard: README, AGENTS.md, CLAUDE.md, CHANGELOG.md,
 * SECURITY.md, catalog-info.yaml, .editorconfig, .nvmrc, .docs/TODO.md; the
 * README sections in the order of .docs/reference/readme-template.md in core;
 * and, for a code repository, also .docs/adr, the guard hooks in .tools/hooks,
 * .claude/agents and the uniform npm scripts (setup, check, format, format:check;
 * setup installs the hooks). Two further checks (ADR 0044) are warnings until
 * --strict makes them fail: checkClutter (files nobody needs; a local agent folder
 * or file that git ignores, such as installed skills in .agents/, passes) and checkRoot (the
 * root entries a kind of repository may have, read from "skribly": { "kind" } in
 * package.json: library, app, site, docs, and the kinds of .tools/repos.json for the rest, cli (agent-skills),
 * infrastructure (infra, github) and tool (the starter)).
 * Inside a git repository --links reads the Markdown files git lists (tracked,
 * plus untracked files that are not ignored), so an ignored folder is never
 * reported; outside one the folder is walked. Windows has no executable bit, so
 * there a hook counts as executable when the git index records it with mode
 * 100755; elsewhere the file system's mode is read.
 * The root entries a kind of repository may have (ROOT_KIND) are the ones the Skribly repositories really keep at
 * their root, read from .tools/repos.json and the folders of the id, tracker, agent and api repositories and the app
 * template; the names of the older layout (ROOT_PENDING) stay allowed until every repository has moved off it.
 * An app may keep npm workspaces in `packages/` at its root (the MCP repository ships its conformance kit there), and
 * the top folder of every entry of `workspaces` in package.json passes in any kind (the sites repository keeps one
 * workspace per site, the newsletter its `site` and `server`). A repository without package.json (docs, or an app
 * that is only planned) may keep the shared `.tools/` and `.claude/` of sync-tools at its root, which the
 * code-repository checks ask for. The community and licence files of a public repository (AUTHORS.md,
 * CODE_OF_CONDUCT.md, CONTRIBUTING.md, and THIRD_PARTY_NOTICES.md, which a build writes and an installer ships) pass in
 * every kind. One repository may keep a root entry that is off its allowlist only as a named exception:
 * `"skribly": { "rootExceptions": { "<entry>": "<file under .docs/>" } }` in package.json, where the file (an ADR or a
 * reference page) exists and names the entry (`<entry>/` for a folder), the entry is at the root, and the allowlist
 * does not already hold it; anything else about an exception is a root finding of its own.
 * The quality gate of knowledge/quality.md in the starter (checkGate) is read from files only, nothing is run: every
 * repository runs the agent-skills rules check (a package.json script or a workflow step); a site also has test:e2e
 * with an axe check, lighthouse-budget.json and an seo.spec test; an app has test:e2e with an axe check and API tests
 * under test/api/, and an app that serves no pages ("skribly": { "ui": false }, such as an API, an MCP server or a bot)
 * needs no axe check. In one repository the gate is a warning until --gate makes it fail; --all reads every repository
 * of .tools/repos.json and repos.private.json, names each one that lacks its gate and exits 1, and --rows prints
 * those repositories as the rows of .docs/plan/standard-gaps.md. An edition (`editions` of a repository, a worktree
 * of it on another branch) is read from its `dir` (the Laravel edition's is `_wt/cms-laravel`, whatever branch that
 * worktree has checked out), or, when that folder is missing, from the worktree that `git worktree list` of the
 * repository names for its branch, which is where the starter leaves an edition whose branch is already checked out
 * elsewhere.
 * Usage: node .tools/check-standard.mjs [dir] [--docs-only] [--links] [--strict] [--gate] [--help]
 *        node .tools/check-standard.mjs --all [--rows] [--root <dir>] [--config <repos.json>] [--private <file>]
 * Zero dependencies, Node 26.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const HELP = `check-standard.mjs: verify the Skribly repository standard.

Usage: node .tools/check-standard.mjs [dir] [--docs-only] [--links] [--strict] [--gate]
       node .tools/check-standard.mjs --all [--rows] [--root <dir>] [--config <repos.json>] [--private <file>]

  dir          the repository folder (default: the current folder)
  --docs-only  check only the files scaffold-repo.mjs writes (README, AGENTS.md,
               CLAUDE.md, CHANGELOG.md, SECURITY.md, catalog-info.yaml, .editorconfig,
               .nvmrc, .docs/TODO.md)
  --links      also fail on a relative Markdown link that does not resolve; inside a
               git repository only the Markdown files git lists are read (tracked, plus
               untracked files that .gitignore does not exclude)
  --strict     fail on the clutter and root-entry findings too; without it they are
               printed as warnings and the exit code does not change
  --gate       fail when the quality gate of the repository's kind is missing; without
               it the gate is printed as warnings (--docs-only skips the gate)
  --all        check only the quality gate, in every repository of .tools/repos.json and
               .tools/repos.private.json; exit 1 when one lacks its gate
  --rows       with --all, print the repositories that lack their gate as the rows of
               .docs/plan/standard-gaps.md (Repository | Standard | Task | Evidence)
  --root <dir> with --all, the folder that holds the repositories (default: repos.json root)
  --config <f> with --all, another repos.json; --private <f> another private list (default:
               repos.private.json beside the config, when it exists)
  --help       print this text

Quality gate (knowledge/quality.md in the starter), read from files only, nothing is run:
  every repository  the agent-skills rules check: a package.json script or a step in
                    .github/workflows/*.yml that runs "agent-skills rules ... --check"
  site              a "test:e2e" script in the root package.json; an axe check in the e2e
                    tests (AxeBuilder or an axe-core import in an e2e file: a file in an
                    e2e/ folder, with e2e in its name, or named by a test:e2e script; or
                    @axe-core/playwright in the dependencies); lighthouse-budget.json (a
                    Lighthouse budget array) at the root or in a workspace; an SEO test
                    named seo.spec.*, seo.test.* or seo.e2e.* that names title,
                    description, canonical and hreflang
  app               "test:e2e" with the axe check as above; API tests: a *.test.* or
                    *.spec.* file under a test/api/ folder; an app that serves no pages
                    says "skribly": { "kind": "app", "ui": false } and needs no axe check
The kind is "skribly": { "kind" } in package.json; with --all a repository without it takes
the kind of repos.json (a template, cli, tool or infrastructure needs the rules check only).

Clutter (ADR 0044): .agents/, a .claude/skills/ folder that the generator's lock
.skribly/agent-files.json records (a copy; any other skill folder is hand-written and
passes), GEMINI.md, .skribly/agent-files.json, a .mcp.json with no server. Inside a git
repository the local agent files that git ignores (.agents/, GEMINI.md, the lock and the
skill copies it records) are someone's installed skills, not kept files, and pass.
Root entries: package.json carries "skribly": { "kind": "library" | "app" | "site" | "docs" |
"cli" | "infrastructure" | "tool" };
without a package.json the kind is docs. Every root entry (files git lists, or the
folder's entries outside git) must be on the allowlist of that kind; an entry off it is
named. The top folder of each "workspaces" entry of package.json passes too. Some names
of the older layout stay allowed until every repository has moved off it. AUTHORS.md,
CODE_OF_CONDUCT.md, CONTRIBUTING.md and THIRD_PARTY_NOTICES.md pass in every kind.
An entry off the allowlist passes only as a named exception of the repository:
"skribly": { "rootExceptions": { "<entry>": "<file under .docs/>" } }, where the file
exists and names the entry ("<entry>/" for a folder), the entry is at the root and the
allowlist does not already hold it.

README.md must open with a "# Name" line, or with a centred logo block (<p align="center">
holding an image) followed by the name as an <h1> element. There is exactly one top-level
title, and it comes before the first "## " section. The file holds the "## " sections of the README template
in order: Quick start, Features, Part of the Skribly ecosystem, Development, Documentation,
Changelog, Authors (the five names, in order), Licence. A documentation-only repository, as
scaffold-repo.mjs writes it, has no Features and no Changelog; the other sections keep
the same order.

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
  ['quick start', true],
  ['part of the skribly ecosystem', true],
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

function standardSpace(char) {
  return char !== undefined && /\s/.test(char)
}

function standardLineEnd(char) {
  return char === '\n' || char === '\r' || char === '\u2028' || char === '\u2029'
}

function standardWordEnd(char) {
  return char === undefined || !/[A-Za-z0-9_]/.test(char)
}

function catalogHas(text, field) {
  const needle = `${field}:`
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
    let start = at
    while (start > 0 && standardSpace(text[start - 1])) start -= 1
    if (start === at) continue
    let indented = start === 0
    for (let i = start; i < at - 1 && !indented; i += 1) {
      if (standardLineEnd(text[i])) indented = true
    }
    if (!indented) continue
    let value = at + needle.length
    while (standardSpace(text[value])) value += 1
    if (value < text.length) return true
  }
  return false
}

function skipStandardSpace(text, at) {
  let end = at
  while (standardSpace(text[end])) end += 1
  return end
}

function logoTitle(opening) {
  const prefix = '<p align="center">'
  if (!opening.startsWith(prefix)) return false
  const limit = opening.indexOf('</p>', prefix.length)
  if (limit < 0) return false
  let at = opening.indexOf('<img', prefix.length)
  while (at >= 0 && at < limit) {
    if (!standardWordEnd(opening[at + 4])) {
      at = opening.indexOf('<img', at + 4)
      continue
    }
    const close = opening.indexOf('>', at + 4)
    if (close < 0) return false
    const paragraph = skipStandardSpace(opening, close + 1)
    if (opening.startsWith('</p>', paragraph)) {
      const heading = skipStandardSpace(opening, paragraph + 4)
      if (opening.startsWith('<h1', heading) && standardWordEnd(opening[heading + 3])) return true
    }
    at = opening.indexOf('<img', close + 1)
  }
  return false
}

function readmeHeadings(text) {
  const headings = []
  let start = 0
  while (start < text.length) {
    let end = start
    while (end < text.length && !standardLineEnd(text[end])) end += 1
    if (text.startsWith('## ', start)) {
      let from = start + 3
      while (from < end && text[from] === ' ') from += 1
      let last = end
      while (last > from && standardSpace(text[last - 1])) last -= 1
      if (last > from) {
        headings.push({ name: text.slice(from, last).toLowerCase(), index: start })
      } else if (end - start > 3) {
        const name = from < end ? text[from] : text[end - 1]
        headings.push({ name: name.toLowerCase(), index: start })
      }
    }
    start = end + 1
  }
  return headings
}

function checkDocs(dir, problems) {
  for (const name of DOC_FILES) {
    if (!isFile(join(dir, name))) problems.push(`missing file: ${name}`)
  }
  if (isFile(join(dir, 'CLAUDE.md')) && read(join(dir, 'CLAUDE.md')).trim() !== '@AGENTS.md') {
    problems.push('CLAUDE.md must hold exactly one line: @AGENTS.md')
  }
  if (isFile(join(dir, 'AGENTS.md'))) {
    const agents = read(join(dir, 'AGENTS.md'))
    let end = agents.length
    while (end > 0 && agents[end - 1] === '\n') end -= 1
    const lines = agents.slice(0, end).split('\n').length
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
      ['owner', 'spec.owner'],
      ['lifecycle', 'spec.lifecycle'],
      ['system', 'spec.system']
    ]) {
      const found = typeof pattern === 'string' ? catalogHas(text, pattern) : pattern.test(text)
      if (!found) problems.push(`catalog-info.yaml lacks ${label}`)
    }
  }
  if (isFile(join(dir, '.nvmrc')) && !/^\d+/.test(read(join(dir, '.nvmrc')).trim())) {
    problems.push('.nvmrc must hold a Node version such as 26')
  }
}

function checkTitle(text, problems) {
  const opening = text.trimStart()
  const plain = /^# \S/.test(opening)
  const logo = logoTitle(opening)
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
  const headings = readmeHeadings(text)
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

const KINDS = new Set(['library', 'app', 'site', 'docs', 'cli', 'infrastructure', 'tool'])
const KIND_NAMES = 'library, app, site, docs, cli, infrastructure or tool'
const ROOT_SHARED = [
  'README.md',
  'AGENTS.md',
  'CLAUDE.md',
  'CHANGELOG.md',
  'SECURITY.md',
  'LICENSE',
  'CREDITS.md',
  'AUTHORS.md',
  'CODE_OF_CONDUCT.md',
  'CONTRIBUTING.md',
  'THIRD_PARTY_NOTICES.md',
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
const ROOT_KIND = {
  docs: ['.tools', '.claude'],
  library: ['presets', 'generated', 'css', 'astro', 'fonts', 'tokens', 'site', 'migrations', 'compat.json', 'patterns'],
  app: [
    'migrations',
    'generated',
    'nginx',
    'vendor',
    'lang',
    'e2e',
    'compose.yaml',
    '.dependency-cruiser.cjs',
    '.squawk.toml',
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
    'electron-builder.yml',
    'electron.vite.config.ts',
    '.gitleaksignore',
    'assets',
    'storage',
    'lighthouse-budget.json',
    'packages',
    'proxy.ts'
  ],
  site: ['vendor', 'public', 'e2e', 'lighthouse-budget.json'],
  cli: [
    'bin',
    'cli',
    'shared',
    'skills',
    'skills.json',
    'rules',
    'rules.json',
    'schema',
    'templates',
    'assets',
    '.gitattributes',
    '.gitleaksignore',
    '.claude-plugin',
    '.codex-plugin',
    '.cursor-plugin',
    '.antigravity-plugin',
    'gemini-extension.json'
  ],
  infrastructure: ['DEPLOY.md', '.sops.yaml', 'backup', 'cloudflare', 'dns', 'secrets', 'server', 'workers'],
  tool: [
    'starter.mjs',
    'lib',
    'dashboard',
    'knowledge',
    'skills',
    'status',
    'e2e',
    'repos.json',
    'sites.json',
    'vendor-skills.json',
    '.gitattributes',
    '.agents',
    '.gemini',
    '.opencode'
  ]
}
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
  docs: [],
  cli: ['.prettierrc.json', 'VERSION'],
  infrastructure: ['.prettierrc.json'],
  tool: ['.prettierrc.json']
}
const ROOT_PATTERN = {
  library: /^(?:[\w-]+\.css|icons(?:-[\w-]+)?\.(?:css|json|svg))$/
}
const ROOT_PENDING_ALL = ['.cursor', '.mcp.json']
const ROOT_CONFIG = /^(?:tsconfig(?:\.[\w-]+)?\.json|[\w-]+(?:\.[\w-]+)?\.config\.(?:ts|mts|cts|js|mjs|cjs))$/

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

function isIgnored(dir, rel) {
  try {
    git(['check-ignore', '-q', '--', rel], dir)
    return true
  } catch {
    return false
  }
}

function checkClutter(dir, advice) {
  const kept = (rel) => existsSync(join(dir, rel)) && !isIgnored(dir, rel)
  if (kept('.agents')) advice.push('clutter: .agents/ is not kept (ADR 0044)')
  if (kept('GEMINI.md')) advice.push('clutter: GEMINI.md is not kept (ADR 0044)')
  const lock = join(dir, '.skribly', 'agent-files.json')
  if (isFile(lock) && !isIgnored(dir, '.skribly/agent-files.json')) {
    advice.push('clutter: .skribly/agent-files.json is not kept (ADR 0044)')
    let recorded = []
    try {
      recorded = Object.keys(JSON.parse(read(lock)).files ?? {})
    } catch {
      advice.push('clutter: .skribly/agent-files.json is not valid JSON')
    }
    for (const name of recorded) {
      if (/^\.claude\/skills\/[^/]+$/.test(name) && kept(name))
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

function rootExceptions(dir, manifest, entries, allowed, advice) {
  const listed = manifest?.skribly?.rootExceptions
  if (listed === undefined) return new Set()
  if (listed === null || typeof listed !== 'object' || Array.isArray(listed)) {
    advice.push('root: "rootExceptions" must map a root entry to the file under .docs/ that records why it stays')
    return new Set()
  }
  const kept = new Set()
  for (const [name, doc] of Object.entries(listed)) {
    const path = typeof doc === 'string' ? doc.replace(/^\.\//, '') : ''
    const inside = path.startsWith('.docs/') && !path.split('/').includes('..')
    if (!entries.includes(name)) {
      advice.push(`root: the exception for ${name} names no root entry; remove it`)
    } else if (allowed.has(name)) {
      advice.push(`root: ${name} is on the allowlist already; remove its exception`)
    } else if (!inside || !isFile(join(dir, path))) {
      advice.push(`root: the exception for ${name} must name a file under .docs/ that exists`)
    } else {
      const named = isDir(join(dir, name)) ? `${name}/` : name
      if (read(join(dir, path)).includes(named)) kept.add(name)
      else advice.push(`root: ${path} does not name ${named}, so it does not record why ${name} stays`)
    }
  }
  return kept
}

function checkRoot(dir, advice) {
  const found = readKind(dir)
  if (found.invalid) return
  if (found.missing) {
    advice.push(`root: package.json has no "skribly": { "kind": ... } key (${KIND_NAMES})`)
    return
  }
  const kind = found.kind
  if (!KINDS.has(kind)) {
    advice.push(`root: package.json names the unknown kind "${kind}" (${KIND_NAMES})`)
    return
  }
  const manifest = readJson(join(dir, 'package.json'))
  const allowed = new Set([
    ...ROOT_SHARED,
    ...(kind === 'docs' ? [] : ROOT_CODE),
    ...ROOT_KIND[kind],
    ...ROOT_PENDING[kind],
    ...ROOT_PENDING_ALL,
    ...workspaceRoots(manifest)
  ])
  const passes = (name) =>
    allowed.has(name) || (kind !== 'docs' && ROOT_CONFIG.test(name)) || ROOT_PATTERN[kind]?.test(name) === true
  const entries = rootEntries(dir).toSorted()
  const kept = rootExceptions(dir, manifest, entries, new Set(entries.filter(passes)), advice)
  for (const name of entries) {
    if (!passes(name) && !kept.has(name)) advice.push(`root: ${name} is not on the allowlist of a ${kind} repository`)
  }
}

const GATE_SKIP = new Set([
  ...SKIP_DIRS,
  'vendor',
  '.docs',
  'public',
  'storage',
  'test-results',
  'playwright-report',
  'out',
  'release'
])
const CODE_FILE = /\.[cm]?[jt]sx?$/
const RULES_CALL = /\bagent-skills(?:\.mjs)?\s+rules\b[^\n;&|]*--check\b/
const AXE_USE = /AxeBuilder|['"]@?axe-core\b/
const SEO_FILE = /^seo\.(?:spec|test|e2e)\.[cm]?[jt]sx?$/
const SEO_WORDS = ['title', 'description', 'canonical', 'hreflang']
const API_TEST = /(?:^|\/)test\/api\/(?:.+\/)?[^/]+\.(?:test|spec)\.[cm]?[jt]sx?$/
const BUDGET = 'lighthouse-budget.json'
const GATE = {
  e2e: 'a `test:e2e` script',
  axe: 'an axe check in the e2e tests',
  budget: '`lighthouse-budget.json`',
  seo: 'an `seo.spec` test of title, description, canonical and hreflang',
  api: 'API tests under `test/api/`',
  rules: 'the `agent-skills rules --check` script'
}
const GATE_KIND = {
  site: ['e2e', 'axe', 'budget', 'seo', 'rules'],
  app: ['e2e', 'axe', 'api', 'rules']
}

function readJson(file) {
  try {
    return JSON.parse(read(file))
  } catch {
    return null
  }
}

function workspaceDirs(dir, manifest) {
  const patterns = Array.isArray(manifest?.workspaces) ? manifest.workspaces : (manifest?.workspaces?.packages ?? [])
  const found = []
  for (const pattern of patterns) {
    if (typeof pattern !== 'string') continue
    if (pattern.endsWith('/*')) {
      const base = join(dir, pattern.slice(0, -2))
      if (isDir(base)) for (const name of readdirSync(base)) if (isDir(join(base, name))) found.push(join(base, name))
    } else if (isDir(join(dir, pattern))) found.push(join(dir, pattern))
  }
  return found
}

function workspaceRoots(manifest) {
  const patterns = Array.isArray(manifest?.workspaces) ? manifest.workspaces : (manifest?.workspaces?.packages ?? [])
  return patterns
    .filter((pattern) => typeof pattern === 'string')
    .map((pattern) => pattern.replace(/^\.\//, '').split('/')[0])
    .filter((name) => name !== '' && name !== '.' && name !== '..' && !/[*?[{]/.test(name))
}

function walkFiles(dir, root, found) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!GATE_SKIP.has(entry.name)) walkFiles(full, root, found)
    } else if (entry.isFile()) found.push(relative(root, full).split(sep).join('/'))
  }
}

function e2eFiles(dir, files, packages) {
  const named = new Set()
  for (const { at, manifest } of packages) {
    const script = manifest?.scripts?.['test:e2e']
    if (typeof script !== 'string') continue
    for (const match of script.matchAll(/[\w./-]+\.[cm]?[jt]sx?\b/g)) {
      const rel = relative(dir, join(at, match[0])).split(sep).join('/')
      if (isFile(join(dir, rel))) named.add(rel)
    }
  }
  return files.filter((rel) => {
    if (!CODE_FILE.test(rel)) return false
    const parts = rel.split('/')
    return named.has(rel) || parts.includes('e2e') || parts.at(-1).toLowerCase().includes('e2e')
  })
}

function hasRulesCheck(dir, manifest) {
  if (Object.values(manifest?.scripts ?? {}).some((script) => typeof script === 'string' && RULES_CALL.test(script)))
    return true
  const workflows = join(dir, '.github', 'workflows')
  if (!isDir(workflows)) return false
  return readdirSync(workflows).some(
    (name) => /\.ya?ml$/.test(name) && isFile(join(workflows, name)) && RULES_CALL.test(read(join(workflows, name)))
  )
}

function budgetGap(dirs, dir) {
  const files = dirs.map((at) => join(at, BUDGET)).filter(isFile)
  if (files.length === 0) return `no ${BUDGET} at the root or in a workspace`
  for (const file of files) {
    const budget = readJson(file)
    const valid =
      Array.isArray(budget) &&
      budget.length > 0 &&
      budget.every((entry) => entry && typeof entry === 'object') &&
      budget.some((entry) => entry.timings || entry.resourceSizes || entry.resourceCounts)
    if (!valid)
      return `${relative(dir, file).split(sep).join('/')} is not a Lighthouse budget array (timings, resourceSizes or resourceCounts)`
  }
  return null
}

function seoGap(dir, files) {
  const tests = files.filter((rel) => SEO_FILE.test(rel.split('/').at(-1)))
  if (tests.length === 0) return 'no seo.spec, seo.test or seo.e2e test file'
  for (const rel of tests) {
    const text = read(join(dir, rel)).toLowerCase()
    if (SEO_WORDS.every((word) => text.includes(word))) return null
  }
  const text = read(join(dir, tests[0])).toLowerCase()
  return `${tests[0]} does not name ${SEO_WORDS.filter((word) => !text.includes(word)).join(', ')}`
}

function checkGate(dir, kind) {
  const manifest = readJson(join(dir, 'package.json'))
  const dirs = [dir, ...workspaceDirs(dir, manifest)]
  const packages = dirs.map((at) => ({ at, manifest: at === dir ? manifest : readJson(join(at, 'package.json')) }))
  const noPages = kind === 'app' && manifest?.skribly?.ui === false
  const needs = (GATE_KIND[kind] ?? ['rules']).filter((key) => !(noPages && key === 'axe'))
  const files = []
  if (needs.length > 1) walkFiles(dir, dir, files)
  const gaps = []
  const gap = (key, evidence) => gaps.push({ key, task: GATE[key], evidence })
  if (needs.includes('e2e') && typeof manifest?.scripts?.['test:e2e'] !== 'string')
    gap('e2e', manifest ? 'package.json has no test:e2e script' : 'no package.json')
  if (needs.includes('axe')) {
    const dependency = packages.some(({ manifest: entry }) =>
      Boolean(entry?.dependencies?.['@axe-core/playwright'] ?? entry?.devDependencies?.['@axe-core/playwright'])
    )
    const used = e2eFiles(dir, files, packages).some((rel) => AXE_USE.test(read(join(dir, rel))))
    if (!dependency && !used) gap('axe', 'no AxeBuilder or axe-core in the e2e files and no @axe-core/playwright')
  }
  if (needs.includes('budget')) {
    const evidence = budgetGap(dirs, dir)
    if (evidence) gap('budget', evidence)
  }
  if (needs.includes('seo')) {
    const evidence = seoGap(dir, files)
    if (evidence) gap('seo', evidence)
  }
  if (needs.includes('api') && !files.some((rel) => API_TEST.test(rel)))
    gap('api', 'no test file under a test/api/ folder')
  if (!hasRulesCheck(dir, manifest)) gap('rules', 'no script or workflow step runs agent-skills rules --check')
  return gaps
}

function gateRow(entry) {
  const what = GATE_KIND[entry.kind]
    ? `the quality gate of ${entry.kind === 'app' ? 'an' : 'a'} ${entry.kind}`
    : 'the quality gate'
  const task = `Add ${what}: ${entry.gaps.map((gap) => gap.task).join('; ')}.`
  const evidence = `${entry.gaps.map((gap) => gap.evidence).join('; ')} (\`check-standard --all\`).`
  return `| ${entry.id} | gate | ${task} | ${evidence.charAt(0).toUpperCase()}${evidence.slice(1)} |`
}

function repoDir(root, repo) {
  const dir = join(root, repo.dir)
  if (isDir(dir) || repo.worktreeOf === undefined || !isDir(join(root, repo.worktreeOf))) return dir
  try {
    const block = git(['worktree', 'list', '--porcelain'], join(root, repo.worktreeOf))
      .replace(/\r\n?/g, '\n')
      .split('\n\n')
      .find((entry) => entry.split('\n').includes(`branch refs/heads/${repo.branch}`))
    return block === undefined ? dir : block.split('\n')[0].replace(/^worktree /, '')
  } catch {
    return dir
  }
}

function gateAll(options) {
  const here = dirname(fileURLToPath(import.meta.url))
  const configFile = resolve(options.config ?? join(here, 'repos.json'))
  const config = readJson(configFile)
  if (!config || !Array.isArray(config.repos)) {
    err(`check-standard: ${configFile} is not a repos.json with "repos"`)
    return 2
  }
  const privateFile = resolve(options.private ?? join(dirname(configFile), 'repos.private.json'))
  const extra = isFile(privateFile) ? (readJson(privateFile)?.repos ?? []) : []
  const root = resolve(options.root ?? String(config.root ?? '.').replace(/^~(?=$|\/)/, homedir()))
  const repos = []
  for (const repo of [...config.repos, ...extra]) {
    repos.push(repo)
    for (const edition of repo.editions ?? []) repos.push({ ...repo, ...edition, editions: [], worktreeOf: repo.dir })
  }
  const lacking = []
  let skipped = 0
  for (const repo of repos) {
    const dir = repoDir(root, repo)
    if (!isDir(dir)) {
      skipped += 1
      if (!options.rows) out(`gate: ${repo.id}: folder ${repo.dir} not found, skipped`)
      continue
    }
    const own = readJson(join(dir, 'package.json'))?.skribly?.kind
    const kind = KINDS.has(own) ? own : repo.kind
    const gaps = checkGate(dir, kind)
    if (gaps.length === 0) {
      if (!options.rows) out(`gate: ${repo.id} (${kind}): ok`)
      continue
    }
    lacking.push({ id: repo.id, kind, gaps })
    if (!options.rows) out(`gate: ${repo.id} (${kind}): ${gaps.map((gap) => gap.evidence).join('; ')}`)
  }
  if (options.rows) for (const entry of lacking) out(gateRow(entry))
  else {
    const note = skipped > 0 ? `, ${skipped} skipped (no folder)` : ''
    out(`check-standard --all: ${lacking.length} of ${repos.length - skipped} repositories lack their gate${note}`)
  }
  return lacking.length > 0 ? 1 : 0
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

// Reads the links of a Markdown file in one pass, also when many brackets are not closed.
const LINK_WHITE_SPACE = /\s/

function forward(text, test) {
  let from = -1
  let found = -1
  return (index) => {
    if (from >= 0 && index >= from && (found === text.length || index <= found)) return found
    from = index
    let at = index
    while (at < text.length && !test(text[at])) at += 1
    found = at
    return at
  }
}

const isLabelEnd = (char) => char === ']' || char === '\n'
const isNotSpace = (char) => !LINK_WHITE_SPACE.test(char)
const isTokenEnd = (char) => char === ')' || char === '>' || LINK_WHITE_SPACE.test(char)
const isQuote = (char) => char === '"'

function* markdownLinks(text) {
  const labelEnd = forward(text, isLabelEnd)
  const nonSpace = forward(text, isNotSpace)
  const tokenEnd = forward(text, isTokenEnd)
  const quote = forward(text, isQuote)
  let open = text.indexOf('[')
  while (open >= 0) {
    const close = labelEnd(open + 1)
    if (close >= text.length) return
    let next = close + 1
    if (text[close] === ']' && text[close + 1] === '(') {
      let begin = nonSpace(close + 2)
      if (text[begin] === '<' && begin + 1 < text.length && !isTokenEnd(text[begin + 1])) begin += 1
      const end = tokenEnd(begin)
      if (end > begin) {
        let at = text[end] === '>' ? end + 1 : end
        const after = nonSpace(at)
        let valid = true
        if (after > at && text[after] === '"') {
          const ending = quote(after + 1)
          if (ending >= text.length) valid = false
          else at = nonSpace(ending + 1)
        } else at = after
        if (valid && text[at] === ')') {
          yield text.slice(begin, end)
          next = at + 1
        }
      }
    }
    open = text.indexOf('[', next)
  }
}

function checkLinks(dir, problems) {
  const files = []
  markdownFiles(dir, files)
  for (const file of files) {
    const text = stripCode(read(file))
    for (const target of markdownLinks(text)) {
      if (/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(target)) continue
      const path = decodeURIComponent(target.split('#')[0].split('?')[0])
      if (path === '') continue
      if (!existsSync(resolve(dirname(file), path))) problems.push(`broken link in ${relative(dir, file)}: ${target}`)
    }
  }
}

const FLAGS = new Set(['--docs-only', '--links', '--strict', '--gate', '--all', '--rows'])
const VALUES = new Set(['--root', '--config', '--private'])

function parse(argv) {
  const flags = new Set()
  const values = {}
  const rest = []
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (FLAGS.has(arg)) flags.add(arg)
    else if (VALUES.has(arg)) {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('--')) return { error: `${arg} needs a value` }
      values[arg.slice(2)] = value
      index += 1
    } else if (arg.startsWith('--')) return { error: `unknown option ${arg}` }
    else rest.push(arg)
  }
  return { flags, values, rest }
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP)
    return 0
  }
  const parsed = parse(argv)
  if (parsed.error) {
    err(`check-standard: ${parsed.error}`)
    return 2
  }
  const { flags, values, rest } = parsed
  if (flags.has('--all')) {
    if (rest.length > 0) {
      err('check-standard: --all takes no folder; --root names the folder of the repositories')
      return 2
    }
    return gateAll({ ...values, rows: flags.has('--rows') })
  }
  if (flags.has('--rows') || Object.keys(values).length > 0) {
    err('check-standard: --rows, --root, --config and --private go with --all')
    return 2
  }
  const dir = resolve(rest[0] ?? '.')
  if (!isDir(dir)) {
    err(`check-standard: ${dir} is not a folder`)
    return 2
  }
  const docsOnly = flags.has('--docs-only')
  const problems = []
  checkDocs(dir, problems)
  checkReadme(dir, problems, docsOnly)
  if (!docsOnly) checkCode(dir, problems)
  if (flags.has('--links')) checkLinks(dir, problems)
  const advice = []
  checkClutter(dir, advice)
  checkRoot(dir, advice)
  const kind = readKind(dir).kind
  const gaps = docsOnly
    ? []
    : checkGate(dir, kind).map((gap) => `gate: ${gap.evidence}; a ${kind} repository needs ${gap.task}`)
  const strict = flags.has('--strict')
  const gate = flags.has('--gate')
  if (strict) problems.push(...advice)
  if (gate) problems.push(...gaps)
  for (const problem of problems) out(`standard: ${problem}`)
  if (!strict) for (const warning of advice) out(`standard: warning: ${warning}`)
  if (!gate) for (const warning of gaps) out(`standard: warning: ${warning}`)
  const notes = []
  if (!strict && advice.length > 0) notes.push(`${advice.length} warnings (--strict makes them fail)`)
  if (!gate && gaps.length > 0) notes.push(`${gaps.length} gate gaps (--gate makes them fail)`)
  const note = notes.length > 0 ? ` and ${notes.join(' and ')}` : ''
  out(`check-standard: ${dir} (${docsOnly ? 'docs only' : 'code repository'}) has ${problems.length} problems${note}`)
  return problems.length > 0 ? 1 : 0
}

process.exit(main(process.argv.slice(2)))
