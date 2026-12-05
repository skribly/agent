/*
 * Plain-file store of extension profiles. Profiles of a project (scope `project`) are the person's own and live in
 * `profiles.json` of the extensions folder in the app's data folder, next to the pick of each workspace; profiles of
 * a team (scope `team`) live in the repository, in `.skribly/extensions/profiles.json`, so the team shares them
 * through git. The pick is always kept on the person's side, never in the repository, and a profile names plugins
 * and their prompts only, so neither a cloned repository nor an imported file enables or grants anything. Every
 * entry is checked again when it is read and an entry that fails is ignored and counted; a team folder that goes
 * through a symbolic link is treated as absent. Reads and writes go through the containment helper and a file is
 * replaced through a temporary one. The module takes its folders as arguments and has no Electron import, so it is
 * tested on temporary folders.
 */
import path from 'node:path'
import {
  buildProfileBundle,
  checkProfile,
  isProfileId,
  mergeProfiles,
  parseProfileBundle,
  rebuildPlan,
  type ExtensionProfile,
  type InstalledPlugin,
  type ProfileBundle,
  type ProfileMerge,
  type ProfileScope,
  type RebuildStep
} from '@shared/plugin-profiles'
import { readInside, replaceFile } from './contained'
import { isWritable, teamRoot, type ProjectRef } from './additions-store'

export type ProfileLocation = 'user' | 'team'
export type StoredProfile = ExtensionProfile & { location: ProfileLocation }

export interface ProfilesState {
  profiles: StoredProfile[]
  picked: string | null
  ignored: number
  teamWritable: boolean
}

export interface ProfilesImport extends Omit<ProfileMerge, 'profiles'> {
  problems: string[]
}

interface FileState {
  profiles: ExtensionProfile[]
  picked: Record<string, string>
  ignored: number
}

export const PROFILES_FILE = 'profiles.json'
const FILE_VERSION = 1
const MAX_FILE_BYTES = 2 * 1024 * 1024
const PROJECT_ID = /^[A-Za-z0-9][\w.:-]{0,127}$/

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

function readFile(base: string, parts: string[]): FileState {
  const empty: FileState = { profiles: [], picked: {}, ignored: 0 }
  let raw: Buffer | undefined
  try {
    raw = readInside(base, parts, MAX_FILE_BYTES)
  } catch {
    return empty
  }
  if (!raw) return empty
  let data: unknown
  try {
    data = JSON.parse(raw.toString('utf8'))
  } catch {
    return { ...empty, ignored: 1 }
  }
  if (!isObject(data) || !Array.isArray(data.profiles)) return { ...empty, ignored: 1 }
  const state: FileState = { profiles: [], picked: {}, ignored: 0 }
  const ids = new Set<string>()
  for (const item of data.profiles) {
    const result = checkProfile(item)
    if (!result.ok || ids.has(result.profile.id)) state.ignored += 1
    else {
      ids.add(result.profile.id)
      state.profiles.push(result.profile)
    }
  }
  if (isObject(data.picked))
    for (const [project, id] of Object.entries(data.picked))
      if (PROJECT_ID.test(project) && isProfileId(id)) state.picked[project] = id
  return state
}

const serialize = (state: Omit<FileState, 'ignored'>, withPicks: boolean): string =>
  JSON.stringify(
    { version: FILE_VERSION, profiles: state.profiles, ...(withPicks ? { picked: state.picked } : {}) },
    null,
    2
  ) + '\n'

const teamWritable = (project?: ProjectRef): boolean =>
  project ? isWritable(teamRoot(project.path), project.path) : false

const located = (profiles: ExtensionProfile[], location: ProfileLocation): StoredProfile[] =>
  profiles.map((profile) => Object.assign({}, profile, { location }))

export interface ProfilesStoreOptions {
  userRoot: string
  now?: () => Date
}

export function createProfilesStore(options: ProfilesStoreOptions) {
  const now = options.now ?? (() => new Date())
  const userParts = [PROFILES_FILE]
  const teamOf = (project: ProjectRef): { base: string; parts: string[] } => ({
    base: project.path,
    parts: [...path.relative(project.path, teamRoot(project.path)).split(path.sep), PROFILES_FILE]
  })
  const readUser = (): FileState => readFile(options.userRoot, userParts)
  const readTeam = (project?: ProjectRef): FileState => {
    if (!project) return { profiles: [], picked: {}, ignored: 0 }
    const { base, parts } = teamOf(project)
    const state = readFile(base, parts)
    return { ...state, profiles: state.profiles.filter((p) => p.scope === 'team'), picked: {} }
  }

  const writeUser = (state: FileState): void => {
    replaceFile(options.userRoot, userParts, serialize(state, true))
  }
  const writeTeam = (project: ProjectRef | undefined, profiles: ExtensionProfile[]): void => {
    if (!project) throw new Error('Profil zespołu należy do projektu. Otwórz projekt i spróbuj ponownie.')
    if (!teamWritable(project)) throw new Error('Folder rozszerzeń zespołu w tym projekcie jest tylko do odczytu.')
    const { base, parts } = teamOf(project)
    replaceFile(base, parts, serialize({ profiles, picked: {} }, false))
  }
  const writeScope = (scope: ProfileScope, project: ProjectRef | undefined, profiles: ExtensionProfile[]): void => {
    if (scope === 'team') writeTeam(project, profiles)
    else writeUser({ ...readUser(), profiles })
  }
  const listScope = (scope: ProfileScope, project?: ProjectRef): ExtensionProfile[] =>
    scope === 'team' ? readTeam(project).profiles : readUser().profiles.filter((p) => p.scope === 'project')

  const list = (project?: ProjectRef): ProfilesState => {
    const user = readUser()
    const team = readTeam(project)
    const profiles: StoredProfile[] = [
      ...located(
        user.profiles.filter((p) => p.scope === 'project'),
        'user'
      ),
      ...located(team.profiles, 'team')
    ]
    const pick = project ? user.picked[project.id] : undefined
    return {
      profiles,
      picked: pick && profiles.some((p) => p.id === pick) ? pick : null,
      ignored: user.ignored + team.ignored + user.profiles.filter((p) => p.scope !== 'project').length,
      teamWritable: teamWritable(project)
    }
  }

  const find = (id: string, project?: ProjectRef): StoredProfile => {
    const hit = list(project).profiles.find((p) => p.id === id)
    if (!hit) throw new Error('Nie ma takiego profilu rozszerzeń.')
    return hit
  }

  return {
    list,

    save(input: unknown, project?: ProjectRef): ExtensionProfile {
      const result = checkProfile(isObject(input) ? { ...input, updatedAt: now().toISOString() } : input)
      if (!result.ok) throw new Error(`Profil rozszerzeń jest niepoprawny: ${result.problems.join('; ')}`)
      const { profile } = result
      const rest = listScope(profile.scope, project).filter((p) => p.id !== profile.id)
      writeScope(profile.scope, project, [...rest, profile])
      return profile
    },

    remove(id: string, project?: ProjectRef): void {
      const hit = find(id, project)
      writeScope(
        hit.scope,
        project,
        listScope(hit.scope, project).filter((p) => p.id !== id)
      )
      const user = readUser()
      const picked = Object.fromEntries(Object.entries(user.picked).filter(([, pick]) => pick !== id))
      if (Object.keys(picked).length !== Object.keys(user.picked).length) writeUser({ ...user, picked })
    },

    pick(project: ProjectRef, id: string | null): void {
      if (id !== null) find(id, project)
      const user = readUser()
      const picked = { ...user.picked }
      if (id === null) delete picked[project.id]
      else picked[project.id] = id
      writeUser({ ...user, picked })
    },

    exportBundle(ids: string[] | undefined, project?: ProjectRef): ProfileBundle {
      const all = list(project).profiles.map(({ location: _location, ...profile }) => profile)
      return buildProfileBundle(ids ? all.filter((p) => ids.includes(p.id)) : all, now())
    },

    importBundle(text: string, replace: boolean, project?: ProjectRef, dryRun = false): ProfilesImport {
      const parsed = parseProfileBundle(text)
      if (!parsed.ok) return { added: [], replaced: [], kept: [], problems: parsed.problems }
      const summary: ProfilesImport = { added: [], replaced: [], kept: [], problems: [] }
      for (const scope of ['project', 'team'] as const) {
        const incoming = parsed.profiles.filter((p) => p.scope === scope)
        if (!incoming.length) continue
        if (scope === 'team' && !teamWritable(project)) {
          summary.problems.push(`${incoming.length} team profile(s) need an open project whose folder can be written`)
          continue
        }
        const merge = mergeProfiles(listScope(scope, project), incoming, replace)
        summary.added.push(...merge.added)
        summary.replaced.push(...merge.replaced)
        summary.kept.push(...merge.kept)
        if (!dryRun && (merge.added.length || merge.replaced.length)) writeScope(scope, project, merge.profiles)
      }
      return summary
    },

    rebuild(id: string, installed: InstalledPlugin[], project?: ProjectRef): RebuildStep[] {
      return rebuildPlan(find(id, project), installed)
    }
  }
}

export type ProfilesStore = ReturnType<typeof createProfilesStore>
