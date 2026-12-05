/*
 * Extension profiles: a named set of plugins for a project or a team, each kept with the wish it was built
 * from, so the set can be picked by a workspace, moved to another machine as one file and rebuilt by a coding agent
 * after an update of the app. A profile names plugins and keeps their prompts; it never carries a switch or a granted
 * permission, so importing a profile enables nothing and every plugin still goes through review and enable. The
 * bundle is one JSON file with its own format id and version; reading it lists every problem at once and refuses
 * text that looks like a secret (the same rule as the additions of the Extensions tab). rebuildPlan compares a
 * profile with the plugins found in the data folder and returns, for each missing plugin or each plugin built for
 * another API version, the prompt to hand to the building agent. Pure functions only, shared by both processes.
 */
import { findSecret } from './additions'
import { isPluginName, supportsApi } from './plugin-api'

export const PROFILE_BUNDLE_FORMAT = 'skribly-extension-profiles'
export const PROFILE_BUNDLE_VERSION = 1
export const PROFILE_SCOPES = ['project', 'team'] as const
export type ProfileScope = (typeof PROFILE_SCOPES)[number]

export const MAX_PROFILES = 50
export const MAX_PROFILE_PLUGINS = 50
export const MAX_PROMPT = 4000
export const MAX_PROFILE_NAME = 60
export const MAX_BUNDLE_BYTES = 1024 * 1024

export interface ProfilePlugin {
  name: string
  prompt: string
  version?: string
}

export interface ExtensionProfile {
  id: string
  name: string
  scope: ProfileScope
  plugins: ProfilePlugin[]
  updatedAt: string
}

export interface ProfileBundle {
  format: typeof PROFILE_BUNDLE_FORMAT
  version: typeof PROFILE_BUNDLE_VERSION
  exportedAt: string
  profiles: ExtensionProfile[]
}

export type ProfileResult = { ok: true; profile: ExtensionProfile } | { ok: false; problems: string[] }
export type BundleResult = { ok: true; profiles: ExtensionProfile[] } | { ok: false; problems: string[] }

export interface InstalledPlugin {
  name: string
  version: string
  apiVersion: string
}

export interface RebuildStep {
  name: string
  prompt: string
  reason: 'missing' | 'api'
}

export interface ProfileMerge {
  profiles: ExtensionProfile[]
  added: string[]
  replaced: string[]
  kept: string[]
}

const PROFILE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max

export const isProfileId = (value: unknown): value is string => typeof value === 'string' && PROFILE_ID.test(value)

function plugin(raw: unknown, at: string, problems: string[], seen: Set<string>): ProfilePlugin | undefined {
  if (!isObject(raw)) return void problems.push(`${at} is not an object`)
  if (!isPluginName(raw.name)) return void problems.push(`${at}.name is not a plugin name`)
  if (seen.has(raw.name)) return void problems.push(`${at}.name "${raw.name}" is listed twice`)
  seen.add(raw.name)
  if (!text(raw.prompt, MAX_PROMPT))
    return void problems.push(`${at}.prompt must be text of at most ${MAX_PROMPT} characters`)
  if (findSecret(raw.prompt)) return void problems.push(`${at}.prompt looks like it holds a secret`)
  if (raw.version !== undefined && (typeof raw.version !== 'string' || !SEMVER.test(raw.version)))
    return void problems.push(`${at}.version must be x.y.z`)
  return { name: raw.name, prompt: raw.prompt.trim(), ...(raw.version ? { version: raw.version as string } : {}) }
}

export function checkProfile(raw: unknown, at = 'profile'): ProfileResult {
  const problems: string[] = []
  if (!isObject(raw)) return { ok: false, problems: [`${at} is not an object`] }
  if (!isProfileId(raw.id)) problems.push(`${at}.id must be 1 to 40 lowercase letters, digits or dashes`)
  if (!text(raw.name, MAX_PROFILE_NAME))
    problems.push(`${at}.name must be text of at most ${MAX_PROFILE_NAME} characters`)
  else if (findSecret(raw.name)) problems.push(`${at}.name looks like it holds a secret`)
  if (!(PROFILE_SCOPES as readonly unknown[]).includes(raw.scope)) problems.push(`${at}.scope must be project or team`)
  if (typeof raw.updatedAt !== 'string' || Number.isNaN(Date.parse(raw.updatedAt)))
    problems.push(`${at}.updatedAt must be a date`)
  const plugins: ProfilePlugin[] = []
  if (!Array.isArray(raw.plugins)) problems.push(`${at}.plugins must be a list`)
  else if (raw.plugins.length > MAX_PROFILE_PLUGINS)
    problems.push(`${at}.plugins has more than ${MAX_PROFILE_PLUGINS} entries`)
  else {
    const seen = new Set<string>()
    raw.plugins.forEach((item: unknown, i: number) => {
      const entry = plugin(item, `${at}.plugins[${i}]`, problems, seen)
      if (entry) plugins.push(entry)
    })
  }
  if (problems.length) return { ok: false, problems }
  return {
    ok: true,
    profile: {
      id: raw.id as string,
      name: (raw.name as string).trim(),
      scope: raw.scope as ProfileScope,
      plugins,
      updatedAt: new Date(raw.updatedAt as string).toISOString()
    }
  }
}

export function buildProfileBundle(profiles: ExtensionProfile[], now: Date): ProfileBundle {
  return { format: PROFILE_BUNDLE_FORMAT, version: PROFILE_BUNDLE_VERSION, exportedAt: now.toISOString(), profiles }
}

export function parseProfileBundle(textValue: string): BundleResult {
  if (textValue.length > MAX_BUNDLE_BYTES) return { ok: false, problems: ['the file is larger than 1 MB'] }
  let data: unknown
  try {
    data = JSON.parse(textValue)
  } catch {
    return { ok: false, problems: ['the file is not JSON'] }
  }
  if (!isObject(data) || data.format !== PROFILE_BUNDLE_FORMAT)
    return { ok: false, problems: ['the file is not a Skribly extension profiles file'] }
  if (data.version !== PROFILE_BUNDLE_VERSION)
    return { ok: false, problems: [`version ${String(data.version)} of the file is not supported`] }
  if (!Array.isArray(data.profiles)) return { ok: false, problems: ['profiles must be a list'] }
  if (data.profiles.length > MAX_PROFILES)
    return { ok: false, problems: [`the file has more than ${MAX_PROFILES} profiles`] }
  const problems: string[] = []
  const profiles: ExtensionProfile[] = []
  const ids = new Set<string>()
  data.profiles.forEach((raw: unknown, i: number) => {
    const result = checkProfile(raw, `profiles[${i}]`)
    if (!result.ok) return void problems.push(...result.problems)
    if (ids.has(result.profile.id)) return void problems.push(`profiles[${i}].id "${result.profile.id}" is used twice`)
    ids.add(result.profile.id)
    profiles.push(result.profile)
  })
  return problems.length ? { ok: false, problems } : { ok: true, profiles }
}

export function mergeProfiles(
  existing: ExtensionProfile[],
  incoming: ExtensionProfile[],
  replace: boolean
): ProfileMerge {
  const byId = new Map(existing.map((p) => [p.id, p]))
  const merge: ProfileMerge = { profiles: [], added: [], replaced: [], kept: [] }
  for (const profile of incoming) {
    if (!byId.has(profile.id)) merge.added.push(profile.id)
    else if (replace) merge.replaced.push(profile.id)
    else {
      merge.kept.push(profile.id)
      continue
    }
    byId.set(profile.id, profile)
  }
  merge.profiles = [...byId.values()].slice(0, MAX_PROFILES)
  return merge
}

export function rebuildPlan(profile: ExtensionProfile, installed: InstalledPlugin[]): RebuildStep[] {
  const found = new Map(installed.map((p) => [p.name, p]))
  return profile.plugins.flatMap((entry): RebuildStep[] => {
    const have = found.get(entry.name)
    if (!have) return [{ name: entry.name, prompt: entry.prompt, reason: 'missing' }]
    if (!supportsApi(have.apiVersion)) return [{ name: entry.name, prompt: entry.prompt, reason: 'api' }]
    return []
  })
}
