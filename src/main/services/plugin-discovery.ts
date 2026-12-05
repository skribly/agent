/*
 * Finds the plugins installed in the app's data folder, the first part of the loader of the extension API
 * (.docs/adr/0002-plugin-api.md). A plugin is a folder `extensions/<name>/` holding `skribly-plugin.json`; the other
 * entries of `extensions/` (the store of the Extensions tab: `index.json` and `skills/`) are not plugins and are left
 * alone, and so is a folder without a manifest. For each plugin it reads the manifest without following a link,
 * validates it with the shared contract, and then checks what the contract cannot check on its own: the folder name
 * is the plugin's name, the entry file exists inside the plugin, and each language file exists and is a flat JSON
 * object of texts. A plugin is either ready, with its typed manifest, or refused, with every problem at once, so the
 * review page can show them. Nothing here runs plugin code, grants a permission or writes a file; the module takes its
 * folder as an argument and has no Electron import, so it is tested on temporary folders.
 */
import fs from 'node:fs'
import path from 'node:path'
import { PLUGIN_MANIFEST_FILE, validateManifest, type PluginManifest } from '@shared/plugin-api'
import { inside, readInside } from './contained'

export type FoundPlugin =
  | { name: string; folder: string; ok: true; manifest: PluginManifest }
  | { name: string; folder: string; ok: false; problems: string[] }

export const NOT_PLUGINS = ['skills']
export const MANIFEST_LIMIT = 64 * 1024
export const LANGUAGE_LIMIT = 256 * 1024

const LINKED = 'a path of the plugin goes through a symbolic link or leaves its folder'

const partsOf = (file: string): string[] => file.split('/')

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

function checkFiles(base: string, name: string, manifest: PluginManifest): string[] {
  const problems: string[] = []
  if (manifest.name !== name) problems.push(`the folder is "${name}" but the manifest names "${manifest.name}"`)
  const main = fileThere(base, name, manifest.main)
  if (main === 'linked') problems.push(`main ${manifest.main}: ${LINKED}`)
  else if (!main) problems.push(`main ${manifest.main} is missing`)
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
  if (!checked.ok) return { name, folder, ok: false, problems: checked.problems }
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
