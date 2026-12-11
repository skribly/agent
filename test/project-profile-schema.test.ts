/*
 * Keeps the mirror of core's project profile (src/shared/project-profile.ts) equal to core's schema, offline. The
 * schema is the copy in test/fixtures/core/project.schema.json (the packed @skribly/core does not ship it); every
 * list, limit and pattern of the mirror is derived from it here, and profileProblems is run against values that
 * the schema accepts and refuses. When the installed @skribly/core ships schema/project.schema.json, the copy must
 * equal it too, so a new core tarball in vendor/ cannot leave the copy behind unnoticed.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  COMMIT_STYLES,
  CONVENTION_FIELDS,
  PACKAGE_MANAGERS,
  PROFILE_COMMANDS,
  PROFILE_FIELDS,
  PROFILE_SCHEMA_ID,
  PROJECT_KEY,
  UPDATED_AT,
  profileProblems
} from '../src/shared/project-profile'

interface Prop {
  const?: unknown
  enum?: string[]
  minLength?: number
  pattern?: string
  required?: string[]
  items?: Prop
  properties: Record<string, Prop>
}
interface Schema extends Prop {
  $id: string
}

const read = (file: string): Schema => JSON.parse(fs.readFileSync(file, 'utf8')) as Schema
const copy = read(path.join(__dirname, 'fixtures', 'core', 'project.schema.json'))
const installedFile = path.join(process.cwd(), 'node_modules', '@skribly', 'core', 'schema', 'project.schema.json')
const props = copy.properties
const conv = props.conventions?.properties ?? {}
const cmds = props.commands?.properties ?? {}
const tracker = props.tracker ?? { properties: {} }
const valid = {
  version: 1,
  name: 'app',
  description: 'x',
  stack: ['node'],
  languages: ['typescript'],
  packageManager: 'npm',
  frameworks: ['react'],
  commands: { install: 'npm ci' },
  conventions: {
    commitStyle: 'conventional',
    commitLanguage: 'en',
    codeLanguage: 'en',
    defaultBranch: 'main',
    notes: ['a']
  },
  tracker: { url: 'https://tracker.example.com', projectKey: 'WEB' },
  updatedAt: '2026-12-11T09:00:00.000Z'
}
const bad = (value: unknown): string[] => profileProblems(value)

describe('the copy of core project.schema.json', () => {
  it.skipIf(!fs.existsSync(installedFile))('equals the schema of the installed @skribly/core', () => {
    expect(copy).toEqual(read(installedFile))
  })
})

describe('the mirror of the project profile', () => {
  it('names the schema and the same fields as core', () => {
    expect(PROFILE_SCHEMA_ID).toBe(copy.$id)
    expect([...PROFILE_FIELDS].toSorted()).toEqual(Object.keys(props).toSorted())
    expect([...CONVENTION_FIELDS].toSorted()).toEqual(Object.keys(conv).toSorted())
    expect(copy.required).toEqual(['version', 'name'])
    expect(props.version?.const).toBe(1)
  })

  it('has the same lists as core, in the same order', () => {
    expect([...PACKAGE_MANAGERS]).toEqual(props.packageManager?.enum)
    expect([...COMMIT_STYLES]).toEqual(conv.commitStyle?.enum)
    expect([...PROFILE_COMMANDS]).toEqual(Object.keys(cmds))
  })

  it('has the same patterns as core', () => {
    expect(PROJECT_KEY.source).toBe(tracker.properties.projectKey?.pattern)
    expect(UPDATED_AT.source).toBe(props.updatedAt?.pattern)
    expect(tracker.required).toEqual(['url', 'projectKey'])
  })

  it('accepts a profile with every field of the schema', () => {
    expect(Object.keys(valid).toSorted()).toEqual(
      Object.keys(props)
        .filter((k) => k !== '$schema')
        .toSorted()
    )
    expect(bad(valid)).toEqual([])
    expect(bad({ ...valid, $schema: copy.$id, unknownField: 1 })).toEqual([])
  })

  it('refuses what the required fields and the limits of the schema refuse', () => {
    expect(bad({ ...valid, version: 2 })).toEqual(['version'])
    expect(bad({ ...valid, name: '' })).toEqual(['name'])
    expect(bad({ version: 1 })).toEqual(['name'])
    expect(bad({ ...valid, packageManager: 'make' })).toEqual(['packageManager'])
    for (const key of ['stack', 'languages', 'frameworks']) {
      expect(props[key]?.items?.minLength).toBe(1)
      expect(bad({ ...valid, [key]: [''] })).toEqual([key])
    }
    for (const key of PROFILE_COMMANDS) {
      expect(cmds[key]?.minLength).toBe(1)
      expect(bad({ ...valid, commands: { [key]: '' } })).toEqual([`commands.${key}`])
    }
    expect(bad({ ...valid, conventions: { commitStyle: 'x' } })).toEqual(['conventions.commitStyle'])
    for (const key of ['commitLanguage', 'codeLanguage']) {
      const min = conv[key]?.minLength ?? 0
      expect(bad({ ...valid, conventions: { [key]: 'e'.repeat(min - 1) } })).toEqual([`conventions.${key}`])
      expect(bad({ ...valid, conventions: { [key]: 'e'.repeat(min) } })).toEqual([])
    }
    expect(conv.defaultBranch?.minLength).toBe(1)
    expect(bad({ ...valid, conventions: { defaultBranch: '' } })).toEqual(['conventions.defaultBranch'])
    expect(conv.notes?.items?.minLength).toBe(1)
    expect(bad({ ...valid, conventions: { notes: [''] } })).toEqual(['conventions.notes'])
  })

  it('refuses the tracker keys and dates that the schema patterns refuse', () => {
    const key = new RegExp(tracker.properties.projectKey?.pattern ?? '(?!)')
    for (const projectKey of ['WEB', 'A', 'ABCDEFGHIJ', 'web', '1A', 'ABCDEFGHIJK', 'W-B', '']) {
      const problems = bad({ ...valid, tracker: { ...valid.tracker, projectKey } })
      expect(problems.length === 0).toBe(key.test(projectKey))
    }
    expect(bad({ ...valid, tracker: { projectKey: 'WEB' } })).toEqual(['tracker'])
    expect(bad({ ...valid, tracker: { url: 'not a url', projectKey: 'WEB' } })).toEqual(['tracker'])
    const date = new RegExp(props.updatedAt?.pattern ?? '(?!)')
    const dates = [
      '2026-12-11T09:00:00Z',
      '2026-12-11T09:00:00.123+01:00',
      '2028-02-29T00:00:00Z',
      '2026-02-29T00:00:00Z',
      '2026-02-30T00:00:00Z',
      '2026-12-11T09:00:00',
      '2026-12-11',
      '2026-12-11 09:00:00Z',
      '2026-13-01T00:00:00Z',
      'yesterday'
    ]
    for (const updatedAt of dates) expect(bad({ ...valid, updatedAt }).length === 0).toBe(date.test(updatedAt))
  })
})
