/*
 * Manages project documentation generated or maintained by Skribly agents.
 * It reads documentation state, runs documentation sessions, and preserves legacy documentation markers.
 * .docs/ is made in two steps: first a skeleton from facts readable without a model (structure, languages, commands,
 * dependencies), free and always in line with the repo; then an agent adds what a script cannot know: architecture, data
 * flow, decisions. Files written by a person are never overwritten, and nothing is written through a symbolic link: a
 * cloned repository whose `.docs` folder or one of its files is a link (dangling or not) gets no file outside itself.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { AgentId, FileNode, TerminalInfo } from '@shared/types'
import { LEGACY_DOCS_MARK } from '../legacy'
import { git, isRepo } from './git'
import { tree } from './files'
import { getProject } from './projects'
import { createTerminal } from './pty'

const AUTO = '<!-- skribly:auto — plik generowany; usuń ten znacznik, jeśli edytujesz go ręcznie -->'

const EXT_LANG: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JavaScript',
  vue: 'Vue',
  svelte: 'Svelte',
  py: 'Python',
  php: 'PHP',
  java: 'Java',
  kt: 'Kotlin',
  cs: 'C#',
  go: 'Go',
  rs: 'Rust',
  rb: 'Ruby',
  swift: 'Swift',
  dart: 'Dart',
  css: 'CSS',
  scss: 'SCSS',
  html: 'HTML',
  sql: 'SQL',
  c: 'C',
  cpp: 'C++',
  tex: 'LaTeX'
}

const isAuto = (text: string): boolean => text.includes('skribly:auto') || text.includes(LEGACY_DOCS_MARK)

const within = (root: string, target: string): boolean => {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function plainTarget(root: string, file: string): boolean {
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return false
  } catch {}
  const dir = path.dirname(file)
  try {
    if (fs.lstatSync(dir).isSymbolicLink()) return false
    return within(fs.realpathSync(root), fs.realpathSync(dir))
  } catch {
    return within(path.resolve(root), path.resolve(dir))
  }
}

function writeIfAuto(root: string, file: string, content: string, created: string[]): void {
  if (!plainTarget(root, file)) return
  if (fs.existsSync(file) && !isAuto(fs.readFileSync(file, 'utf8'))) return
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${AUTO}\n\n${content.trim()}\n`)
  created.push(file)
}

export async function scanProject(root: string) {
  const nodes = await tree(root)
  const flat: string[] = []
  const walk = (list: typeof nodes) => list.forEach((n) => (n.dir ? walk(n.children || []) : flat.push(n.path)))
  walk(nodes)
  const langs = new Map<string, number>()
  for (const f of flat) {
    const lang = EXT_LANG[f.split('.').pop()?.toLowerCase() || '']
    if (lang) langs.set(lang, (langs.get(lang) || 0) + 1)
  }
  const top = nodes.map((n) => `${n.dir ? '📁' : '📄'} ${n.name}${n.dir ? `/ (${countFiles(n)} plików)` : ''}`)
  const commands: string[] = []
  const deps: string[] = []
  const pkg = path.join(root, 'package.json')
  if (fs.existsSync(pkg)) {
    try {
      const json = JSON.parse(fs.readFileSync(pkg, 'utf8'))
      for (const [k, v] of Object.entries<string>(json.scripts || {})) commands.push(`| \`npm run ${k}\` | \`${v}\` |`)
      for (const k of Object.keys({ ...json.dependencies })) deps.push(`- ${k} (${json.dependencies[k]})`)
    } catch {}
  }
  const composer = path.join(root, 'composer.json')
  if (fs.existsSync(composer)) {
    try {
      const json = JSON.parse(fs.readFileSync(composer, 'utf8'))
      for (const k of Object.keys(json.scripts || {})) commands.push(`| \`composer ${k}\` | |`)
      for (const k of Object.keys(json.require || {})) deps.push(`- ${k} (${json.require[k]})`)
    } catch {}
  }
  const makefile = path.join(root, 'Makefile')
  if (fs.existsSync(makefile)) {
    for (const m of fs.readFileSync(makefile, 'utf8').matchAll(/^([\w-]+):/gm)) commands.push(`| \`make ${m[1]}\` | |`)
  }
  const recent = (await isRepo(root))
    ? (await git(root, ['log', '-15', '--format=- %h %s (%an, %ad)', '--date=short']).catch(() => '')).trim()
    : ''
  return { files: flat.length, langs: [...langs].toSorted((a, b) => b[1] - a[1]), top, commands, deps, recent }
}

const countFiles = (n: FileNode): number => (n.dir ? (n.children || []).reduce((s, c) => s + countFiles(c), 0) : 1)

export async function docsGenerate(opts: {
  projectId: string
  agent: AgentId
}): Promise<{ created: string[]; terminal?: TerminalInfo }> {
  const project = getProject(opts.projectId)
  const scan = await scanProject(project.path)
  const dir = path.join(project.path, '.docs')
  const created: string[] = []
  writeIfAuto(
    project.path,
    path.join(dir, 'README.md'),
    `# ${project.name} — dokumentacja

| Plik | Zawartość |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | struktura repozytorium, języki, główne moduły |
| [COMMANDS.md](COMMANDS.md) | jak uruchomić, zbudować i przetestować |
| [DEPENDENCIES.md](DEPENDENCIES.md) | zależności i do czego służą |
| [DECISIONS.md](DECISIONS.md) | decyzje projektowe i ich powody |

Ostatnie zmiany:

${scan.recent || '_(brak historii git)_'}`,
    created
  )
  writeIfAuto(
    project.path,
    path.join(dir, 'ARCHITECTURE.md'),
    `# Architektura

Plików w repozytorium: ${scan.files}. Języki: ${scan.langs.map(([l, n]) => `${l} (${n})`).join(', ') || 'nie rozpoznano'}.

## Katalog główny

${scan.top.map((t) => `- ${t}`).join('\n')}

## Moduły i przepływ danych

_Do uzupełnienia przez agenta: główne moduły, odpowiedzialności, przepływ żądania od wejścia do zapisu._`,
    created
  )
  writeIfAuto(
    project.path,
    path.join(dir, 'COMMANDS.md'),
    `# Polecenia

| Polecenie | Co robi |
|---|---|
${scan.commands.join('\n') || '| _(nie wykryto)_ | |'}`,
    created
  )
  writeIfAuto(
    project.path,
    path.join(dir, 'DEPENDENCIES.md'),
    `# Zależności\n\n${scan.deps.join('\n') || '_(nie wykryto)_'}`,
    created
  )
  const decisions = path.join(dir, 'DECISIONS.md')
  if (plainTarget(project.path, decisions) && !fs.existsSync(decisions)) {
    fs.writeFileSync(
      path.join(dir, 'DECISIONS.md'),
      '# Decyzje\n\nJedna decyzja na akapit: **tytuł** — co wybrano i dlaczego, co odrzucono.\n'
    )
    created.push(path.join(dir, 'DECISIONS.md'))
  }
  const skill = fs.existsSync(path.join(project.path, '.claude/skills/project-docs'))
  const prompt =
    skill && opts.agent === 'claude'
      ? '/project-docs'
      : 'W katalogu .docs/ jest szkielet dokumentacji wygenerowany z repozytorium. Uzupełnij ARCHITECTURE.md (moduły, odpowiedzialności, przepływ danych), opisz w COMMANDS.md, co robi każde polecenie, a w DEPENDENCIES.md po co są najważniejsze zależności. Czytaj tylko pliki potrzebne do tego opisu. Na końcu zaproponuj krótki AGENTS.md (do 30 linii) odsyłający do .docs/ — pokaż go, nie zapisuj bez mojej zgody.'
  const terminal = await createTerminal({
    kind: opts.agent,
    cwd: project.path,
    projectId: project.id,
    title: `.docs · ${opts.agent}`,
    prompt
  })
  return { created: created.map((f) => path.relative(project.path, f)), terminal }
}
