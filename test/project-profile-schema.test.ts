/*
 * Keeps the read-only project profile reader (src/shared/project-profile.ts) in step with core's schema, offline. The
 * schema is the copy in test/fixtures/core/project.schema.json (the packed @skribly/core does not ship it). The fields
 * the reader keeps are read from what parseProjectProfile returns for a profile with every field, the commands from
 * PROFILE_COMMANDS, and the tracker key pattern from the keys it accepts; each is compared with the schema. When the
 * installed @skribly/core ships schema/project.schema.json, the copy must equal it too, so a new core tarball in
 * vendor/ cannot leave the copy behind unnoticed.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseProjectProfile, PROFILE_COMMANDS } from '../src/shared/project-profile'

interface Prop {
  const?: unknown
  enum?: string[]
  pattern?: string
  required?: string[]
  properties?: Record<string, Prop>
}
interface Schema extends Prop {
  $id: string
  properties: Record<string, Prop>
}

const read = (file: string): Schema => JSON.parse(fs.readFileSync(file, 'utf8')) as Schema
const copy = read(path.join(__dirname, 'fixtures', 'core', 'project.schema.json'))
const installedFile = path.join(process.cwd(), 'node_modules', '@skribly', 'core', 'schema', 'project.schema.json')
const props = copy.properties
const conv = props.conventions?.properties ?? {}
const cmds = props.commands?.properties ?? {}
const tracker = props.tracker?.properties ?? {}
const full = {
  $schema: copy.$id,
  version: 1,
  name: 'app',
  description: 'x',
  stack: ['node'],
  languages: ['typescript'],
  packageManager: 'npm',
  frameworks: ['react'],
  commands: Object.fromEntries(Object.keys(cmds).map((k) => [k, `run ${k}`])),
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
const sorted = (keys: Iterable<string>): string[] => [...keys].toSorted()

describe('the copy of core project.schema.json', () => {
  it('is the project profile schema of core', () => {
    expect(copy.$id).toBe('https://core.skribly.pl/schemas/project.schema.json')
    expect(copy.required).toEqual(['version', 'name'])
    expect(props.version?.const).toBe(1)
  })

  it.skipIf(!fs.existsSync(installedFile))('equals the schema of the installed @skribly/core', () => {
    expect(copy).toEqual(read(installedFile))
  })
})

describe('the project profile reader', () => {
  it('keeps every field of the schema and no other', () => {
    const parsed = parseProjectProfile(full)
    expect(parsed).toBeDefined()
    expect(sorted([...Object.keys(parsed ?? {}), '$schema', 'version'])).toEqual(sorted(Object.keys(props)))
  })

  it('keeps every convention of the schema', () => {
    expect(sorted(Object.keys(parseProjectProfile(full)?.conventions ?? {}))).toEqual(sorted(Object.keys(conv)))
  })

  it('reads the same commands as the schema, in the same order', () => {
    expect([...PROFILE_COMMANDS]).toEqual(Object.keys(cmds))
    expect(sorted(Object.keys(parseProjectProfile(full)?.commands ?? {}))).toEqual(sorted(Object.keys(cmds)))
    const extra = parseProjectProfile({ ...full, commands: { ...full.commands, deploy: 'make deploy' } })
    expect(sorted(Object.keys(extra?.commands ?? {}))).toEqual(sorted(Object.keys(cmds)))
  })

  it('needs the version and the name the schema requires', () => {
    expect(parseProjectProfile({ ...full, version: 2 })).toBeUndefined()
    expect(parseProjectProfile({ ...full, name: '' })).toBeUndefined()
    const { name: _name, ...nameless } = full
    expect(parseProjectProfile(nameless)).toBeUndefined()
  })

  it('accepts the tracker keys of the schema pattern and drops the others', () => {
    const key = new RegExp(tracker.projectKey?.pattern ?? '(?!)')
    expect(props.tracker?.required).toEqual(['url', 'projectKey'])
    for (const projectKey of ['WEB', 'A', 'ABCDEFGHIJ', 'web', '1A', 'ABCDEFGHIJK', 'W-B', '']) {
      const kept = parseProjectProfile({ ...full, tracker: { ...full.tracker, projectKey } })?.tracker !== undefined
      expect(kept).toBe(key.test(projectKey))
    }
    expect(parseProjectProfile({ ...full, tracker: { projectKey: 'WEB' } })?.tracker).toBeUndefined()
  })
})
