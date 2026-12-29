/*
 * The contract of a Skribly Agent plugin, version 1 of the extension API (.docs/adr/0002-plugin-api.md): the manifest
 * a plugin ships as skribly-plugin.json, what it may contribute, the permissions it declares and the range of API
 * versions it was built for. validateManifest reads an unknown JSON value and returns either a typed manifest or the
 * full list of problems, so a review page can show all of them at once; it never throws. A plugin whose apiVersion
 * range does not include PLUGIN_API_VERSION is refused (supportsApi); a manifest without apiVersion targets the current
 * API, and nothing a plugin contributes reaches the
 * app without a declared permission. Paths are compared as the file systems of macOS and Windows see them
 * (samePath: Unicode NFC, any case, trailing dots and spaces dropped, a declared folder with or without its trailing
 * slash), so a writable data path may not overlap the
 * manifest, the entry or a language file in any spelling. Pure and shared by both processes, and published unchanged as part of the
 * package @skribly/agent-plugin (scripts/agent-plugin.mjs); the runtime of .docs/adr/0005-extension-runtime-and-review.md
 * builds on these types.
 */

export const PLUGIN_API_VERSION = '1.0.0'
const DEFAULT_RANGE = `^${PLUGIN_API_VERSION.split('.').slice(0, 2).join('.')}`
export const PLUGIN_MANIFEST_FILE = 'skribly-plugin.json'

export const CONTRIBUTION_KINDS = [
  'views',
  'commands',
  'settingsSections',
  'taskHooks',
  'trackerHooks',
  'pipelineSteps',
  'auditRules',
  'statusItems',
  'languages'
] as const
export type ContributionKind = (typeof CONTRIBUTION_KINDS)[number]

export const TASK_EVENTS = ['started', 'stageChanged', 'done'] as const
export type TaskEvent = (typeof TASK_EVENTS)[number]
export const TRACKER_EVENTS = ['taskChanged', 'commentAdded'] as const
export type TrackerEvent = (typeof TRACKER_EVENTS)[number]
export const AUDIT_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const
export type AuditSeverity = (typeof AUDIT_SEVERITIES)[number]

export type PluginPermission =
  | { kind: 'files'; paths: string[]; write: boolean }
  | { kind: 'network'; hosts: string[] }
  | { kind: 'commands'; programs: string[] }

export interface Titled {
  id: string
  title: string
}

export interface PluginContributions {
  views: Titled[]
  commands: Titled[]
  settingsSections: Titled[]
  taskHooks: Array<{ event: TaskEvent }>
  trackerHooks: Array<{ event: TrackerEvent }>
  pipelineSteps: Titled[]
  auditRules: Array<Titled & { severity: AuditSeverity }>
  statusItems: Titled[]
  languages: Array<{ code: string; file: string }>
}

export interface PluginManifest {
  name: string
  displayName: string
  version: string
  description: string
  apiVersion: string
  main: string
  permissions: PluginPermission[]
  contributes: PluginContributions
}

export type ManifestResult = { ok: true; manifest: PluginManifest } | { ok: false; problems: string[] }

const NAME = /^[a-z][a-z0-9-]{1,49}$/
const ID = /^[a-z][a-zA-Z0-9.-]{0,63}$/
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/
const RANGE = /^(\^|~|>=)?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/
const HOST = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const PROGRAM = /^[A-Za-z0-9._-]{1,64}$/
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max

export const isPluginName = (value: unknown): value is string => typeof value === 'string' && NAME.test(value)

export function insidePlugin(file: string): boolean {
  if (!file || file.startsWith('/') || file.includes('\\') || /^[A-Za-z]:/.test(file)) return false
  return file.split('/').every((part) => part !== '..' && part !== '.' && part !== '')
}

const withoutFinal = (value: string, characters: string): string => {
  let end = value.length
  while (end > 0 && characters.includes(value.charAt(end - 1))) end -= 1
  return value.slice(0, end)
}

export const foldPart = (part: string): string => withoutFinal(part.normalize('NFC').toLowerCase(), '. ')

export const foldPath = (file: string): string => file.split('/').map(foldPart).join('/')

export function underPath(file: string, folder: string): boolean {
  const wanted = foldPath(file)
  const base = foldPath(withoutFinal(folder, '/'))
  return wanted === base || wanted.startsWith(`${base}/`)
}

export const writablePaths = (permissions: PluginPermission[]): string[] =>
  permissions.flatMap((p) => (p.kind === 'files' && p.write ? p.paths : []))

export const isDataPath = (permissions: PluginPermission[], file: string): boolean =>
  writablePaths(permissions).some((declared) => underPath(file, declared))

function versionParts(version: string): [number, number, number] | undefined {
  const match = SEMVER.exec(version)
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined
}

const compare = (a: number[], b: number[]): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

export function supportsApi(range: string, version: string = PLUGIN_API_VERSION): boolean {
  const match = RANGE.exec(range.trim())
  const have = versionParts(version)
  if (!match || !have) return false
  const [, op, major, minor, patch] = match
  const want = [Number(major), Number(minor ?? 0), Number(patch ?? 0)]
  if (op === '>=') return compare(have, want) >= 0
  if (compare(have, want) < 0) return false
  if (op === '~' || (!op && minor !== undefined && patch === undefined))
    return have[0] === want[0] && have[1] === want[1]
  if (!op && patch !== undefined) return compare(have, want) === 0
  return have[0] === want[0]
}

function permission(raw: unknown, at: string, problems: string[]): PluginPermission | undefined {
  if (!isObject(raw)) return void problems.push(`${at} is not an object`)
  const list = (key: string, valid: (value: string) => boolean): string[] | undefined => {
    const value = raw[key]
    if (!Array.isArray(value) || value.length === 0) return void problems.push(`${at}.${key} must be a non-empty list`)
    const bad = value.filter((item) => typeof item !== 'string' || !valid(item))
    if (bad.length) return void problems.push(`${at}.${key} has invalid entries: ${bad.map(String).join(', ')}`)
    return value as string[]
  }
  switch (raw.kind) {
    case 'files': {
      const paths = list('paths', insidePlugin)
      if (raw.write !== undefined && typeof raw.write !== 'boolean') problems.push(`${at}.write must be true or false`)
      return paths && { kind: 'files', paths, write: raw.write === true }
    }
    case 'network': {
      const hosts = list('hosts', (host) => HOST.test(host))
      return hosts && { kind: 'network', hosts }
    }
    case 'commands': {
      const programs = list('programs', (program) => PROGRAM.test(program))
      return programs && { kind: 'commands', programs }
    }
    default:
      return void problems.push(`${at}.kind must be files, network or commands`)
  }
}

function titled(raw: unknown, at: string, problems: string[], seen: Set<string>): Titled | undefined {
  if (!isObject(raw)) return void problems.push(`${at} is not an object`)
  if (typeof raw.id !== 'string' || !ID.test(raw.id)) return void problems.push(`${at}.id is not a valid id`)
  if (!text(raw.title, 80)) return void problems.push(`${at}.title must be text of at most 80 characters`)
  if (seen.has(raw.id)) return void problems.push(`${at}.id "${raw.id}" is used twice`)
  seen.add(raw.id)
  return { id: raw.id, title: raw.title.trim() }
}

function contributions(raw: unknown, problems: string[]): PluginContributions {
  const out: PluginContributions = {
    views: [],
    commands: [],
    settingsSections: [],
    taskHooks: [],
    trackerHooks: [],
    pipelineSteps: [],
    auditRules: [],
    statusItems: [],
    languages: []
  }
  if (raw === undefined) return out
  if (!isObject(raw)) {
    problems.push('contributes is not an object')
    return out
  }
  for (const key of Object.keys(raw))
    if (!(CONTRIBUTION_KINDS as readonly string[]).includes(key))
      problems.push(`contributes.${key} is not a known kind`)
  const seen = new Set<string>()
  const each = (key: ContributionKind, read: (item: unknown, at: string) => void) => {
    const value = raw[key]
    if (value === undefined) return
    if (!Array.isArray(value)) return void problems.push(`contributes.${key} must be a list`)
    value.forEach((item, i) => read(item, `contributes.${key}[${i}]`))
  }
  for (const key of ['views', 'commands', 'settingsSections', 'pipelineSteps', 'statusItems'] as const)
    each(key, (item, at) => {
      const entry = titled(item, at, problems, seen)
      if (entry) out[key].push(entry)
    })
  each('auditRules', (item, at) => {
    const entry = titled(item, at, problems, seen)
    const severity = isObject(item) ? item.severity : undefined
    if (!(AUDIT_SEVERITIES as readonly unknown[]).includes(severity))
      return void problems.push(`${at}.severity must be one of ${AUDIT_SEVERITIES.join(', ')}`)
    if (entry) out.auditRules.push({ ...entry, severity: severity as AuditSeverity })
  })
  each('taskHooks', (item, at) => {
    const event = isObject(item) ? item.event : undefined
    if (!(TASK_EVENTS as readonly unknown[]).includes(event))
      return void problems.push(`${at}.event must be one of ${TASK_EVENTS.join(', ')}`)
    out.taskHooks.push({ event: event as TaskEvent })
  })
  each('trackerHooks', (item, at) => {
    const event = isObject(item) ? item.event : undefined
    if (!(TRACKER_EVENTS as readonly unknown[]).includes(event))
      return void problems.push(`${at}.event must be one of ${TRACKER_EVENTS.join(', ')}`)
    out.trackerHooks.push({ event: event as TrackerEvent })
  })
  each('languages', (item, at) => {
    if (!isObject(item) || typeof item.code !== 'string' || !LANGUAGE.test(item.code))
      return void problems.push(`${at}.code is not a language code`)
    if (typeof item.file !== 'string' || !insidePlugin(item.file) || !item.file.endsWith('.json'))
      return void problems.push(`${at}.file must be a .json file inside the plugin`)
    out.languages.push({ code: item.code, file: item.file })
  })
  return out
}

export function validateManifest(raw: unknown): ManifestResult {
  const problems: string[] = []
  if (!isObject(raw)) return { ok: false, problems: ['the manifest is not a JSON object'] }
  if (!isPluginName(raw.name))
    problems.push('name must be 2 to 50 lowercase letters, digits or dashes, starting with a letter')
  if (!text(raw.displayName, 60)) problems.push('displayName must be text of at most 60 characters')
  if (typeof raw.version !== 'string' || !versionParts(raw.version)) problems.push('version must be x.y.z')
  if (!text(raw.description, 300)) problems.push('description must be text of at most 300 characters')
  const apiVersion = raw.apiVersion === undefined ? DEFAULT_RANGE : raw.apiVersion
  if (typeof apiVersion !== 'string' || !RANGE.test(apiVersion.trim()))
    problems.push('apiVersion must be a range such as ^1.0')
  else if (!supportsApi(apiVersion))
    problems.push(`apiVersion ${apiVersion} does not include the API of this app (${PLUGIN_API_VERSION})`)
  if (typeof raw.main !== 'string' || !insidePlugin(raw.main) || !/\.m?js$/.test(raw.main))
    problems.push('main must be a .js or .mjs file inside the plugin')
  const permissions: PluginPermission[] = []
  if (raw.permissions !== undefined && !Array.isArray(raw.permissions)) problems.push('permissions must be a list')
  else
    (raw.permissions ?? []).forEach((item: unknown, i: number) => {
      const entry = permission(item, `permissions[${i}]`, problems)
      if (entry) permissions.push(entry)
    })
  const contributes = contributions(raw.contributes, problems)
  if (CONTRIBUTION_KINDS.every((kind) => contributes[kind].length === 0)) problems.push('contributes is empty')
  const code = [PLUGIN_MANIFEST_FILE, ...(typeof raw.main === 'string' ? [raw.main] : [])]
  code.push(...contributes.languages.map((language) => language.file))
  code.push(...contributes.views.map((view) => `views/${view.id}.html`))
  code.push(...contributes.settingsSections.map((section) => `settings/${section.id}.html`))
  for (const file of code)
    if (isDataPath(permissions, file))
      problems.push(`${file} lies in a writable data path in some spelling, where the plugin could change its own code`)
  if (problems.length) return { ok: false, problems }
  return {
    ok: true,
    manifest: {
      name: raw.name as string,
      displayName: (raw.displayName as string).trim(),
      version: raw.version as string,
      description: (raw.description as string).trim(),
      apiVersion: (apiVersion as string).trim(),
      main: raw.main as string,
      permissions,
      contributes
    }
  }
}
