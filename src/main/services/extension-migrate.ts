/*
 * Moves the app's own extension files forward after an update (.docs/adr/0005-extension-runtime-and-review.md,
 * "Updates"), once at start, before the plugin service reads them: `extensions/plugin-grants.json` (format 1: a
 * `version` and a `plugins` map; the format 0 of a hand-written or early file has the map without the version, or
 * the plugins at the top level), `extensions/index.json` of the Extensions tab (format 2 has the per-project switches;
 * a format 1 file gets an empty switch map, which is what the reader made of it anyway) and the layout of
 * `plugin-repos/` (format 1, marked by `plugin-repos/layout.json`; the repositories themselves stay as they are).
 * Before a file changes, a copy is kept beside it as `<file>.v<old>.bak` (never overwritten). A file in a newer format
 * than this app knows, or one that is not JSON, is left alone and named in the notes, so a downgrade loses nothing.
 * Running it again changes nothing. It never touches a plugin's folder, so the digest every switch is bound to stays the
 * same and enabled plugins stay enabled. Every error is caught and reported: the app always starts.
 */
import fs from 'node:fs'
import path from 'node:path'

export const GRANTS_VERSION = 1
export const INDEX_VERSION = 2
export const REPOS_VERSION = 1
export const REPOS_LAYOUT = 'layout.json'

const NAME = /^[a-z][a-z0-9-]{1,49}$/

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export interface MigrationReport {
  migrated: string[]
  notes: string[]
}

function readJson(file: string): { value?: unknown; missing?: boolean; broken?: boolean } {
  let text: string
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return { broken: true }
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return { missing: true }
  }
  try {
    return { value: JSON.parse(text) }
  } catch {
    return { broken: true }
  }
}

function replace(file: string, from: number, value: unknown): void {
  const backup = `${file}.v${from}.bak`
  if (!fs.existsSync(backup)) fs.copyFileSync(file, backup)
  const tmp = `${file}.migrate-${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' })
    fs.renameSync(tmp, file)
  } catch (error) {
    fs.rmSync(tmp, { force: true })
    throw error
  }
}

function migrateGrants(extensions: string, report: MigrationReport): void {
  const file = path.join(extensions, 'plugin-grants.json')
  const read = readJson(file)
  if (read.missing) return
  if (read.broken || !isObject(read.value))
    return void report.notes.push('plugin-grants.json is not readable JSON; left alone')
  const data = read.value
  const version = typeof data.version === 'number' ? data.version : 0
  if (version > GRANTS_VERSION)
    return void report.notes.push(`plugin-grants.json is format ${version}, newer than this app; left alone`)
  if (version === GRANTS_VERSION && isObject(data.plugins)) return
  const source = isObject(data.plugins) ? data.plugins : data
  const plugins = Object.fromEntries(
    Object.entries(source).filter(([name, value]) => NAME.test(name) && isObject(value))
  )
  replace(file, version, { version: GRANTS_VERSION, plugins })
  report.migrated.push(`plugin-grants.json ${version} -> ${GRANTS_VERSION}`)
}

function migrateIndex(extensions: string, report: MigrationReport): void {
  const file = path.join(extensions, 'index.json')
  const read = readJson(file)
  if (read.missing) return
  if (read.broken || !isObject(read.value)) return void report.notes.push('index.json is not readable JSON; left alone')
  const data = read.value
  const version = typeof data.version === 'number' ? data.version : 1
  if (version > INDEX_VERSION)
    return void report.notes.push(`index.json is format ${version}, newer than this app; left alone`)
  if (version === INDEX_VERSION) return
  replace(file, version, {
    ...data,
    version: INDEX_VERSION,
    items: Array.isArray(data.items) ? data.items : [],
    enabled: {}
  })
  report.migrated.push(`index.json ${version} -> ${INDEX_VERSION}`)
}

function migrateRepos(repos: string, report: MigrationReport): void {
  if (!fs.existsSync(repos)) return
  const file = path.join(repos, REPOS_LAYOUT)
  const read = readJson(file)
  if (!read.missing) {
    const version = isObject(read.value) && typeof read.value.version === 'number' ? read.value.version : undefined
    if (version !== undefined && version > REPOS_VERSION)
      report.notes.push(`plugin-repos is layout ${version}, newer than this app; left alone`)
    if (version !== undefined) return
  }
  fs.writeFileSync(file, `${JSON.stringify({ version: REPOS_VERSION }, null, 2)}\n`)
  report.migrated.push(`plugin-repos 0 -> ${REPOS_VERSION}`)
}

export function migrateExtensionData(dirs: { extensions: string; repos: string }): MigrationReport {
  const report: MigrationReport = { migrated: [], notes: [] }
  for (const [name, step] of [
    ['plugin-grants.json', () => migrateGrants(dirs.extensions, report)],
    ['index.json', () => migrateIndex(dirs.extensions, report)],
    ['plugin-repos', () => migrateRepos(dirs.repos, report)]
  ] as const) {
    try {
      step()
    } catch (error) {
      report.notes.push(`${name} could not be migrated: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return report
}
