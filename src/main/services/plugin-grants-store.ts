/*
 * The person's switches for plugins: whether each plugin is enabled and which of its declared permissions are
 * granted, kept in `plugin-grants.json` of the extensions folder in the app's data folder, never in a plugin's folder
 * or a repository. Nothing is enabled or granted until the person does it, and a grant beyond the manifest is
 * refused (src/shared/plugin-grants.ts). Each switch is bound to a SHA-256 of the plugin's whole folder (every file
 * except `.git` and the declared writable data paths, with its path). The digest of an enable is handed in: the plugin
 * service computes it from the reviewed commit, never from the live folder, so a plugin that changes in any way after
 * it was reviewed (a rebuild, a pull, a hand edit) counts as off and is marked as changed until the person reviews
 * and enables it again; a folder with a symbolic link, more than 2000 files or more than 50 MB has no digest and
 * cannot be enabled. Disabling keeps the
 * grants for the next review and forgetting drops them; a kept grant that the current manifest no longer declares is
 * left out of the state, so a review after an update starts only from what the plugin still asks for. A bad entry
 * in the file is ignored. Reads and writes go through the containment helper; no Electron import, so it is tested on
 * temporary folders.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { underPath, validateManifest, type PluginPermission } from '@shared/plugin-api'
import { checkGrants, coveredBy } from '@shared/plugin-grants'
import { writablePaths } from '@shared/plugin-permissions'
import { readInside, readNoFollow, replaceFile } from './contained'
import type { FoundPlugin } from './plugin-discovery'

export const GRANTS_FILE = 'plugin-grants.json'
export const MAX_DIGEST_FILES = 2000
export const MAX_DIGEST_BYTES = 50 * 1024 * 1024
const MAX_GRANTS_BYTES = 1024 * 1024
const HASH = /^[a-f0-9]{64}$/
const NAME = /^[a-z][a-z0-9-]{1,49}$/

export interface PluginSwitch {
  enabled: boolean
  granted: PluginPermission[]
  digest: string
  changedAt: string
}

export interface PluginGrantState {
  name: string
  enabled: boolean
  changed: boolean
  granted: PluginPermission[]
  digest: string | null
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

function filesOf(folder: string, skip: string[]): string[] | null {
  const out: string[] = []
  const skipped = (at: string): boolean => skip.some((data) => underPath(at, data))
  const walk = (rel: string): boolean => {
    for (const entry of fs.readdirSync(path.join(folder, rel), { withFileTypes: true })) {
      const at = rel ? `${rel}/${entry.name}` : entry.name
      if (skipped(at)) continue
      if (entry.isSymbolicLink()) return false
      if (entry.isDirectory()) {
        if (entry.name === '.git' && !rel) continue
        if (!walk(at)) return false
      } else if (entry.isFile()) out.push(at)
      else return false
      if (out.length > MAX_DIGEST_FILES) return false
    }
    return true
  }
  try {
    if (fs.lstatSync(folder).isSymbolicLink() || !walk('')) return null
  } catch {
    return null
  }
  return out.toSorted()
}

export function digestPlugin(folder: string, skip: string[] = []): string | null {
  const files = filesOf(folder, skip)
  if (!files) return null
  const hash = createHash('sha256')
  let total = 0
  try {
    for (const file of files) {
      const data = readNoFollow(path.join(folder, ...file.split('/')), MAX_DIGEST_BYTES)
      total += data.length
      if (total > MAX_DIGEST_BYTES) return null
      hash.update(`${file}\0${data.length}\0`).update(data)
    }
  } catch {
    return null
  }
  return hash.digest('hex')
}

function storedSwitch(raw: unknown): PluginSwitch | undefined {
  if (!isObject(raw) || typeof raw.enabled !== 'boolean' || typeof raw.digest !== 'string' || !HASH.test(raw.digest))
    return undefined
  if (!Array.isArray(raw.granted) || typeof raw.changedAt !== 'string') return undefined
  const probe = validateManifest({
    name: 'probe',
    displayName: 'Probe',
    version: '1.0.0',
    description: 'Probe',
    apiVersion: '^1.0',
    main: 'index.js',
    permissions: raw.granted,
    contributes: { commands: [{ id: 'probe', title: 'Probe' }] }
  })
  if (!probe.ok) return undefined
  return { enabled: raw.enabled, granted: probe.manifest.permissions, digest: raw.digest, changedAt: raw.changedAt }
}

function stateOf(plugin: FoundPlugin, stored: PluginSwitch | undefined): PluginGrantState {
  const digest = plugin.ok ? digestPlugin(plugin.folder, writablePaths(plugin.manifest.permissions)) : null
  const changed = Boolean(stored && stored.digest !== digest)
  return {
    name: plugin.name,
    enabled: Boolean(plugin.ok && stored?.enabled && !changed),
    changed,
    granted: (stored?.granted ?? []).filter((grant) => plugin.ok && coveredBy(grant, plugin.manifest.permissions)),
    digest
  }
}

export interface GrantsStoreOptions {
  userRoot: string
  now?: () => Date
}

export function createGrantsStore(options: GrantsStoreOptions) {
  const now = options.now ?? (() => new Date())
  const read = (): Record<string, PluginSwitch> => {
    let raw: Buffer | undefined
    try {
      raw = readInside(options.userRoot, [GRANTS_FILE], MAX_GRANTS_BYTES)
    } catch {
      return {}
    }
    if (!raw) return {}
    let data: unknown
    try {
      data = JSON.parse(raw.toString('utf8'))
    } catch {
      return {}
    }
    const plugins = isObject(data) && isObject(data.plugins) ? data.plugins : {}
    const out: Record<string, PluginSwitch> = {}
    for (const [name, value] of Object.entries(plugins)) {
      const entry = NAME.test(name) ? storedSwitch(value) : undefined
      if (entry) out[name] = entry
    }
    return out
  }
  const write = (plugins: Record<string, PluginSwitch>): void => {
    replaceFile(options.userRoot, [GRANTS_FILE], JSON.stringify({ version: 1, plugins }, null, 2) + '\n')
  }

  return {
    state(plugins: FoundPlugin[]): PluginGrantState[] {
      const stored = read()
      return plugins.map((plugin) => stateOf(plugin, stored[plugin.name]))
    },

    enable(plugin: FoundPlugin, granted: PluginPermission[], digest: string | null): PluginGrantState {
      if (!plugin.ok) throw new Error('Tej wtyczki nie można włączyć, bo ma błędy w manifeście albo w plikach.')
      const problems = checkGrants(granted, plugin.manifest.permissions)
      if (problems.length) throw new Error(`Wtyczka nie deklaruje tych uprawnień: ${problems.join('; ')}`)
      if (!digest || !HASH.test(digest))
        throw new Error('Folderu tej wtyczki nie da się sprawdzić (dowiązanie, za dużo plików albo za duży).')
      const stored = read()
      stored[plugin.name] = { enabled: true, granted, digest, changedAt: now().toISOString() }
      write(stored)
      return stateOf(plugin, stored[plugin.name])
    },

    disable(name: string): void {
      const stored = read()
      const entry = stored[name]
      if (!entry?.enabled) return
      stored[name] = { ...entry, enabled: false, changedAt: now().toISOString() }
      write(stored)
    },

    forget(name: string): void {
      const stored = read()
      if (!(name in stored)) return
      delete stored[name]
      write(stored)
    }
  }
}

export type GrantsStore = ReturnType<typeof createGrantsStore>
