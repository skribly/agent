/*
 * Finds the plugins installed in the app's data folder, the first part of the loader of the extension API
 * (.docs/adr/0002-plugin-api.md). A plugin is a folder `extensions/<name>/` holding `skribly-plugin.json`; the other
 * entries of `extensions/` (the store of the Extensions tab: `index.json` and `skills/`) are not plugins and are left
 * alone, and so is a folder without a manifest. For each plugin it reads the manifest without following a link,
 * validates it with the shared contract, and then checks what the contract cannot check on its own: the folder name
 * is the plugin's name, the entry file exists inside the plugin, each view and settings section has its page
 * (`views/<id>.html`, `settings/<id>.html`, the convention of .docs/adr/0005-extension-runtime-and-review.md), and each
 * language file exists and is a flat JSON object of texts. The entry, the pages and the language files must be named
 * exactly as on disk: on macOS and Windows a name that differs only by case or Unicode form would open the same file
 * under a spelling the data checks do not expect. The contract itself refuses code inside a writable data path in
 * any spelling. A folder holding a `.git` entry anywhere is refused, because git would read its config outside the
 * sandbox (plugin-git.ts keeps the history in the app's own repository), and so is a folder holding an agent or package
 * manager configuration file (.claude/, .mcp.json, CLAUDE.md, AGENTS.md, .npmrc and the rest of the build guard's
 * list), because a coding agent started in that folder later would read it; the whole tree is walked (links are not
 * followed) and a folder that cannot be read refuses the plugin too. A plugin is self-contained: a package.json that
 * declares dependencies of any kind (the SDK `@skribly/agent-plugin`, which needs no install, excepted) or a
 * node_modules folder anywhere refuses it with the plain reason that plugins can't install packages and the code
 * belongs in the plugin, where the review shows it. A plugin is either ready, with its typed manifest, or refused, with every problem at once, so the
 * review page can show them; a plugin built for another plugin API is refused with the plain reason as its first
 * problem and marked incompatible, so the review page offers to update it. Nothing here runs plugin code, grants a permission or writes a file; the module takes its
 * folder as an argument and has no Electron import, so it is tested on temporary folders.
 */
import fs from 'node:fs'
import path from 'node:path'
import { PLUGIN_MANIFEST_FILE, validateManifest, type PluginManifest } from '@shared/plugin-api'
import { inside, readInside } from './contained'
import { gitEntryIn } from './plugin-git'
import { apiFit, incompatibleReason } from '@shared/plugin-compat'
import { isConfigPath } from '../../../resources/hooks/extension-guard-rules.mjs'

export type FoundPlugin =
  | { name: string; folder: string; ok: true; manifest: PluginManifest }
  | { name: string; folder: string; ok: false; problems: string[]; incompatible?: string }

export const NOT_PLUGINS = ['skills']
export const MANIFEST_LIMIT = 64 * 1024
export const LANGUAGE_LIMIT = 256 * 1024

const LINKED = 'a path of the plugin goes through a symbolic link or leaves its folder'

const partsOf = (file: string): string[] => file.split('/')

export function spelledAsOnDisk(folder: string, file: string): boolean {
  let at = folder
  for (const part of partsOf(file)) {
    try {
      if (!fs.readdirSync(at).includes(part)) return false
    } catch {
      return false
    }
    at = path.join(at, part)
  }
  return true
}

export const pageOf = (kind: 'views' | 'settings', id: string): string => `${kind}/${id}.html`

function fileThere(base: string, name: string, file: string): boolean | 'linked' {
  try {
    return inside(base, [name, ...partsOf(file)], 'file') !== undefined
  } catch {
    return 'linked'
  }
}

function readJson(base: string, parts: string[], limit: number): { value?: unknown; problem?: string } {
  let raw: Buffer | undefined
  try {
    raw = readInside(base, parts, limit)
  } catch {
    return { problem: `not readable: a symbolic link, outside the plugin or larger than ${limit / 1024} KB` }
  }
  if (raw === undefined) return { problem: 'missing' }
  try {
    return { value: JSON.parse(raw.toString('utf8')) as unknown }
  } catch {
    return { problem: 'not valid JSON' }
  }
}

const flatTexts = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((text) => typeof text === 'string')

export const CONFIG_REPORT_LIMIT = 20
export const NO_PACKAGES = "plugins can't install packages; copy the code into the plugin"
export const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
export const SDK_PACKAGE = '@skribly/agent-plugin'

export function nodeModulesIn(folder: string): string[] {
  const found: string[] = []
  const queue = ['']
  while (queue.length) {
    const rel = queue.pop() as string
    let entries: fs.Dirent[] = []
    try {
      entries = fs.readdirSync(path.join(folder, rel), { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const at = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.name.toLowerCase() === 'node_modules') found.push(at)
      else if (entry.isDirectory() && entry.name.toLowerCase() !== '.git') queue.push(at)
    }
  }
  return found.toSorted()
}

export function packageProblems(base: string, name: string): string[] {
  const problems = nodeModulesIn(path.join(base, name)).map((at) => `${at}: ${NO_PACKAGES}`)
  const read = readJson(base, [name, 'package.json'], MANIFEST_LIMIT)
  if (read.problem === 'missing') return problems
  if (read.problem) return [...problems, `package.json is ${read.problem}`]
  const pkg = read.value
  if (typeof pkg !== 'object' || pkg === null || Array.isArray(pkg))
    return [...problems, 'package.json is not an object']
  for (const field of DEPENDENCY_FIELDS) {
    const deps = (pkg as Record<string, unknown>)[field]
    if (deps === undefined) continue
    const names = typeof deps === 'object' && deps !== null && !Array.isArray(deps) ? Object.keys(deps) : ['?']
    const others = names.filter((dep) => dep !== SDK_PACKAGE)
    if (others.length) problems.push(`package.json ${field} (${others.join(', ')}): ${NO_PACKAGES}`)
  }
  return problems
}

export function configEntriesIn(folder: string): { found: string[]; unreadable: boolean } {
  const found: string[] = []
  const queue = ['']
  let unreadable = false
  while (queue.length) {
    const rel = queue.pop() as string
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(path.join(folder, rel), { withFileTypes: true })
    } catch {
      unreadable = true
      continue
    }
    for (const entry of entries) {
      const at = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.name.toLowerCase() === '.git') continue
      if (isConfigPath('/plugin', `/plugin/${at}`)) found.push(at)
      else if (entry.isDirectory()) queue.push(at)
    }
  }
  return { found: found.toSorted(), unreadable }
}

function checkFiles(base: string, name: string, manifest: PluginManifest): string[] {
  const problems: string[] = []
  const gitEntry = gitEntryIn(path.join(base, name))
  if (gitEntry !== undefined)
    problems.push(`${gitEntry} is a git repository; Skribly keeps the plugin's history itself, so remove it`)
  const config = configEntriesIn(path.join(base, name))
  for (const entry of config.found.slice(0, CONFIG_REPORT_LIMIT))
    problems.push(
      `${entry} is an agent or package manager configuration file; a plugin may not carry one, so remove it`
    )
  if (config.found.length > CONFIG_REPORT_LIMIT)
    problems.push(`${config.found.length - CONFIG_REPORT_LIMIT} more agent or package manager configuration files`)
  if (config.unreadable)
    problems.push('a folder of the plugin could not be read, so it could not be checked for agent configuration')
  problems.push(...packageProblems(base, name))
  if (manifest.name !== name) problems.push(`the folder is "${name}" but the manifest names "${manifest.name}"`)
  const main = fileThere(base, name, manifest.main)
  if (main === 'linked') problems.push(`main ${manifest.main}: ${LINKED}`)
  else if (!main) problems.push(`main ${manifest.main} is missing`)
  const pages = [
    ...manifest.contributes.views.map((view) => pageOf('views', view.id)),
    ...manifest.contributes.settingsSections.map((section) => pageOf('settings', section.id))
  ]
  const code = [manifest.main, ...pages, ...manifest.contributes.languages.map((l) => l.file)]
  for (const file of code)
    if (fileThere(base, name, file) === true && !spelledAsOnDisk(path.join(base, name), file))
      problems.push(`${file} differs from the name on disk only by case or Unicode form; use the exact name`)
  for (const page of pages) {
    const there = fileThere(base, name, page)
    if (there === 'linked') problems.push(`page ${page}: ${LINKED}`)
    else if (!there) problems.push(`page ${page} is missing`)
  }
  for (const language of manifest.contributes.languages) {
    const read = readJson(base, [name, ...partsOf(language.file)], LANGUAGE_LIMIT)
    if (read.problem) problems.push(`language file ${language.file} is ${read.problem}`)
    else if (!flatTexts(read.value)) problems.push(`language file ${language.file} must map keys to texts`)
  }
  return problems
}

function readPlugin(base: string, name: string): FoundPlugin {
  const folder = path.join(base, name)
  const read = readJson(base, [name, PLUGIN_MANIFEST_FILE], MANIFEST_LIMIT)
  if (read.problem) return { name, folder, ok: false, problems: [`${PLUGIN_MANIFEST_FILE} is ${read.problem}`] }
  const checked = validateManifest(read.value)
  if (!checked.ok) {
    const range = (read.value as { apiVersion?: unknown } | null)?.apiVersion
    const reason =
      typeof range === 'string' || range === undefined
        ? incompatibleReason(apiFit(range), String(range ?? ''))
        : undefined
    if (!reason) return { name, folder, ok: false, problems: checked.problems }
    const others = checked.problems.filter((p) => !p.startsWith('apiVersion '))
    return { name, folder, ok: false, problems: [reason, ...others], incompatible: reason }
  }
  const problems = checkFiles(base, name, checked.manifest)
  return problems.length
    ? { name, folder, ok: false, problems }
    : { name, folder, ok: true, manifest: checked.manifest }
}

function hasManifest(base: string, entry: fs.Dirent): boolean {
  if (entry.isSymbolicLink()) return fs.existsSync(path.join(base, entry.name, PLUGIN_MANIFEST_FILE))
  return entry.isDirectory() && fs.existsSync(path.join(base, entry.name, PLUGIN_MANIFEST_FILE))
}

export function discoverPlugins(base: string): FoundPlugin[] {
  if (!fs.existsSync(base)) return []
  return fs
    .readdirSync(base, { withFileTypes: true })
    .filter((entry) => !entry.name.startsWith('.') && !NOT_PLUGINS.includes(entry.name) && hasManifest(base, entry))
    .map((entry) =>
      entry.isSymbolicLink()
        ? { name: entry.name, folder: path.join(base, entry.name), ok: false as const, problems: [LINKED] }
        : readPlugin(base, entry.name)
    )
    .toSorted((a, b) => a.name.localeCompare(b.name))
}
