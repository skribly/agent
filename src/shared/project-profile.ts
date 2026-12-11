/*
 * The project profile `.skribly/project.json` as the app reads and writes it. The fields follow the schema of
 * @skribly/core (schema/project.schema.json, src/project), which agent-skills also writes; the vendored core package
 * does not export that module yet, so the shape and the checks are kept here, field for field, and
 * test/project-profile-schema.test.ts fails when they differ from the copy of the schema in test/fixtures/core.
 * profileProblems lists every field that does not match, stringifyProfile writes the file the way core and agent-skills
 * do ($schema first, two-space indent, final newline) and applyProfileEdit changes only the commands and the base
 * branch a person edited, keeping every other field, unknown ones too. The app never writes
 * `.skribly/project.detected.json`, so agent-skills sees an edit made here as set by a person and never overwrites it on
 * the next detection.
 */

export const PROFILE_FILE = '.skribly/project.json'
export const PROFILE_SCHEMA_ID = 'https://core.skribly.pl/schemas/project.schema.json'
export const WORKFLOW_FILE = '.tasks/workflow.md'
export const PROFILE_COMMANDS = ['install', 'dev', 'build', 'test', 'lint', 'typecheck', 'format'] as const
export const PACKAGE_MANAGERS = [
  'npm',
  'pnpm',
  'yarn',
  'bun',
  'deno',
  'composer',
  'pip',
  'uv',
  'poetry',
  'cargo',
  'go',
  'maven',
  'gradle',
  'dotnet',
  'swift',
  'other'
] as const
export const COMMIT_STYLES = ['conventional', 'gitmoji', 'free'] as const
const COMMAND_MAX = 500
export const PROFILE_FIELDS = [
  '$schema',
  'version',
  'name',
  'description',
  'stack',
  'languages',
  'packageManager',
  'frameworks',
  'commands',
  'conventions',
  'tracker',
  'updatedAt'
] as const
export const CONVENTION_FIELDS = ['commitStyle', 'commitLanguage', 'codeLanguage', 'defaultBranch', 'notes'] as const
export const PROJECT_KEY = /^[A-Z][A-Z0-9]{0,9}$/
export const UPDATED_AT =
  /^(?:(?:\d\d[2468][048]|\d\d[13579][26]|\d\d0[48]|[02468][048]00|[13579][26]00)-02-29|\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\d|30)|(?:02)-(?:0[1-9]|1\d|2[0-8])))T(?:(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|([+-](?:[01]\d|2[0-3]):[0-5]\d)))$/

export type ProfileCommand = (typeof PROFILE_COMMANDS)[number]

export interface ProjectProfile {
  $schema?: string
  version: 1
  name: string
  description?: string
  stack?: string[]
  languages?: string[]
  packageManager?: (typeof PACKAGE_MANAGERS)[number]
  frameworks?: string[]
  commands?: Partial<Record<ProfileCommand, string>>
  conventions?: {
    commitStyle?: (typeof COMMIT_STYLES)[number]
    commitLanguage?: string
    codeLanguage?: string
    defaultBranch?: string
    notes?: string[]
  }
  tracker?: { url: string; projectKey: string }
  updatedAt?: string
  [key: string]: unknown
}

export interface ProfileView {
  file: string
  exists: boolean
  profile?: ProjectProfile
  problems: string[]
  workflow: boolean
}

export interface ProfileEdit {
  commands?: Partial<Record<ProfileCommand, string>>
  defaultBranch?: string
}

export interface ProfileDetectResult {
  view: ProfileView
  written: boolean
  changed: string[]
  kept: string[]
  skipped: number
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isText = (v: unknown, min = 1): v is string => typeof v === 'string' && v.length >= min
const isNames = (v: unknown): boolean => Array.isArray(v) && v.every((x) => isText(x))
const hasControl = (value: string): boolean =>
  [...value].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)

export const commandProblem = (value: string): boolean =>
  !value.trim() || value.length > COMMAND_MAX || hasControl(value)

export const branchProblem = (value: string): boolean =>
  !/^[A-Za-z0-9._/-]{1,200}$/.test(value) ||
  value.startsWith('-') ||
  value.startsWith('/') ||
  value.endsWith('/') ||
  value.includes('..') ||
  value.includes('//') ||
  value.endsWith('.lock')

const isUrl = (v: unknown): boolean => {
  if (typeof v !== 'string') return false
  try {
    return Boolean(new URL(v).protocol)
  } catch {
    return false
  }
}

export function profileProblems(value: unknown): string[] {
  if (!isRecord(value)) return ['profile']
  const bad: string[] = []
  const check = (ok: boolean, field: string) => {
    if (!ok) bad.push(field)
  }
  check(value.version === 1, 'version')
  check(isText(value.name), 'name')
  if (value.$schema !== undefined) check(typeof value.$schema === 'string', '$schema')
  if (value.description !== undefined) check(typeof value.description === 'string', 'description')
  for (const key of ['stack', 'languages', 'frameworks']) if (value[key] !== undefined) check(isNames(value[key]), key)
  if (value.packageManager !== undefined)
    check((PACKAGE_MANAGERS as readonly unknown[]).includes(value.packageManager), 'packageManager')
  if (value.commands !== undefined) {
    if (!isRecord(value.commands)) bad.push('commands')
    else
      for (const [key, command] of Object.entries(value.commands))
        if ((PROFILE_COMMANDS as readonly string[]).includes(key)) check(isText(command), `commands.${key}`)
  }
  if (value.conventions !== undefined) {
    const c = value.conventions
    if (!isRecord(c)) bad.push('conventions')
    else {
      if (c.commitStyle !== undefined)
        check((COMMIT_STYLES as readonly unknown[]).includes(c.commitStyle), 'conventions.commitStyle')
      if (c.commitLanguage !== undefined) check(isText(c.commitLanguage, 2), 'conventions.commitLanguage')
      if (c.codeLanguage !== undefined) check(isText(c.codeLanguage, 2), 'conventions.codeLanguage')
      if (c.defaultBranch !== undefined) check(isText(c.defaultBranch), 'conventions.defaultBranch')
      if (c.notes !== undefined) check(isNames(c.notes), 'conventions.notes')
    }
  }
  if (value.tracker !== undefined) {
    const t = value.tracker
    check(isRecord(t) && isUrl(t.url) && typeof t.projectKey === 'string' && PROJECT_KEY.test(t.projectKey), 'tracker')
  }
  if (value.updatedAt !== undefined)
    check(typeof value.updatedAt === 'string' && UPDATED_AT.test(value.updatedAt), 'updatedAt')
  return bad
}

export function stringifyProfile(profile: ProjectProfile): string {
  const { $schema, ...rest } = profile
  return `${JSON.stringify({ $schema: $schema ?? PROFILE_SCHEMA_ID, ...rest }, null, 2)}\n`
}

export function applyProfileEdit(current: ProjectProfile, edit: ProfileEdit, now = new Date()): ProjectProfile {
  const next: ProjectProfile = { ...current }
  if (edit.commands) {
    const commands: Partial<Record<ProfileCommand, string>> = { ...current.commands }
    for (const key of PROFILE_COMMANDS) {
      if (!(key in edit.commands)) continue
      const value = (edit.commands[key] ?? '').trim()
      if (!value) delete commands[key]
      else if (commandProblem(value)) throw new Error(`Polecenie ${key} jest puste, za długie albo ma znak sterujący.`)
      else commands[key] = value
    }
    if (Object.keys(commands).length) next.commands = commands
    else delete next.commands
  }
  if (edit.defaultBranch !== undefined) {
    const branch = edit.defaultBranch.trim()
    const conventions = { ...current.conventions }
    if (!branch) delete conventions.defaultBranch
    else if (branchProblem(branch)) throw new Error(`Nazwa gałęzi ${branch} nie nadaje się na gałąź bazową.`)
    else conventions.defaultBranch = branch
    if (Object.keys(conventions).length) next.conventions = conventions
    else delete next.conventions
  }
  next.updatedAt = now.toISOString()
  return next
}
