/*
 * How a plugin survives an update of the app (.docs/adr/0005-extension-runtime-and-review.md, "Updates"): which plugin
 * API versions this app runs, the plain reason a plugin outside them is switched off, the list of API changes a repair
 * brief carries, and the ids of a plugin's contributions. A plugin targets an API range (`apiVersion`, `^1.0` when the
 * manifest leaves it out); the app runs the current major and, through shims, the previous one (SHIMMED_MAJORS), and
 * never loads anything else. Every command, status item, view and settings section of a plugin is known by its
 * qualified id `<plugin>.<id>`; plugin names are unique, so two plugins never clash, and when an app version brings a
 * built-in with the same qualified id the built-in wins: the plugin's entry is hidden and the reason is logged.
 * Imports nothing from Node or Electron.
 */
import { PLUGIN_API_VERSION, supportsApi, type PluginContributions } from './plugin-api'

export const CURRENT_MAJOR = Number(PLUGIN_API_VERSION.split('.')[0])
export const SHIMMED_MAJORS: number[] = []
export const DEFAULT_API_RANGE = `^${PLUGIN_API_VERSION.split('.').slice(0, 2).join('.')}`

export const PLUGIN_API_CHANGES: Array<{ version: string; agent: string; changes: string[] }> = [
  {
    version: '1.0.0',
    agent: '1.1.0',
    changes: [
      'The first plugin API: a manifest with permissions and nine kinds of contributions, an ES module entry with activate(context), static pages for views and settings sections.',
      'Contribution ids are qualified by the plugin name (<plugin>.<id>); a built-in of the app with the same qualified id wins and hides the plugin entry.',
      'apiVersion may be left out of the manifest; it then means the current API.'
    ]
  }
]

export type ApiFit = 'current' | 'shimmed' | 'too-old' | 'too-new' | 'unreadable'

const RANGE = /^(\^|~|>=)?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/

export function apiFit(range: string | undefined): ApiFit {
  const text = (range ?? DEFAULT_API_RANGE).trim()
  const match = RANGE.exec(text)
  if (!match) return 'unreadable'
  if (supportsApi(text)) return 'current'
  const major = Number(match[2])
  if (SHIMMED_MAJORS.includes(major) && supportsApi(text, `${major}.999.999`)) return 'shimmed'
  return major > CURRENT_MAJOR ? 'too-new' : 'too-old'
}

export function incompatibleReason(fit: ApiFit, range: string): string | undefined {
  if (fit === 'too-old')
    return `built for an older Agent (plugin API ${range}); this Agent runs API ${PLUGIN_API_VERSION}, so the plugin needs an update`
  if (fit === 'too-new')
    return `built for a newer Agent (plugin API ${range}); this Agent runs API ${PLUGIN_API_VERSION}, so update Skribly Agent`
  return undefined
}

export function apiChangesText(): string {
  return PLUGIN_API_CHANGES.map(
    (entry) => `- API ${entry.version} (Agent ${entry.agent}):\n${entry.changes.map((c) => `  - ${c}`).join('\n')}`
  ).join('\n')
}

export const qualifiedId = (plugin: string, id: string): string => `${plugin}.${id}`

export type IdKind = 'commands' | 'statusItems' | 'views' | 'settingsSections'

export const ID_KINDS: IdKind[] = ['commands', 'statusItems', 'views', 'settingsSections']

export const BUILTIN_VIEWS = [
  'home',
  'agents',
  'tasks',
  'code',
  'pipelines',
  'skills',
  'audits',
  'browser',
  'docker',
  'claude',
  'worktrees',
  'resources',
  'plan',
  'documents',
  'themes',
  'help',
  'settings',
  'extend'
]

export const BUILTIN_IDS: ReadonlySet<string> = new Set(BUILTIN_VIEWS.map((view) => `skribly.${view}`))

export interface HiddenEntry {
  kind: IdKind
  id: string
  qualified: string
}

export function visibleContributions(
  plugin: string,
  contributes: PluginContributions,
  builtins: ReadonlySet<string> = BUILTIN_IDS
): { contributes: PluginContributions; hidden: HiddenEntry[] } {
  const hidden: HiddenEntry[] = []
  const out: PluginContributions = { ...contributes }
  for (const kind of ID_KINDS) {
    const list = contributes[kind] as Array<{ id: string; title: string }>
    const kept = list.filter((item) => {
      const qualified = qualifiedId(plugin, item.id)
      if (!builtins.has(qualified)) return true
      hidden.push({ kind, id: item.id, qualified })
      return false
    })
    ;(out as Record<IdKind, Array<{ id: string; title: string }>>)[kind] = kept
  }
  return { contributes: out, hidden }
}

export const REPAIR_LEAD = 'Update this plugin so it runs on this Skribly Agent version.'

export const repairWish = (reason: string): string =>
  `${REPAIR_LEAD} Reason it was switched off: ${reason}\n\nPlugin API changes:\n${apiChangesText()}`
