/*
 * Tests of the extension profiles store on temporary folders: a project profile is kept in the data folder and a
 * team profile in the repository, the pick of a workspace stays on the person's side and is cleared with its
 * profile, a bad entry in either file is ignored and counted, an import keeps or replaces profiles and refuses team
 * profiles without a writable project, a dry run writes nothing, the export round trip keeps the profiles, the
 * rebuild plan names the missing plugins, and a team folder behind a symbolic link is treated as absent.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { teamRoot, type ProjectRef } from '../src/main/services/additions-store'
import { createProfilesStore, PROFILES_FILE } from '../src/main/services/profiles-store'

let tmp: string
let project: ProjectRef

const userRoot = (): string => path.join(tmp, 'data', 'extensions')
const make = () => createProfilesStore({ userRoot: userRoot(), now: () => new Date('2026-11-26T22:00:00Z') })
const entry = (id: string, scope: 'project' | 'team', names = ['sprint-panel']) => ({
  id,
  name: `Profile ${id}`,
  scope,
  plugins: names.map((name) => ({ name, prompt: `Build ${name}.` }))
})

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'profiles-'))
  project = { id: 'p1', path: path.join(tmp, 'repo') }
  fs.mkdirSync(project.path, { recursive: true })
})

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('profiles store', () => {
  it('keeps project profiles in the data folder and team profiles in the repository', () => {
    const store = make()
    store.save(entry('mine', 'project'), project)
    store.save(entry('shared', 'team'), project)
    const user = JSON.parse(fs.readFileSync(path.join(userRoot(), PROFILES_FILE), 'utf8'))
    const team = JSON.parse(fs.readFileSync(path.join(teamRoot(project.path), PROFILES_FILE), 'utf8'))
    expect(user.profiles.map((p: { id: string }) => p.id)).toEqual(['mine'])
    expect(team).toEqual({ version: 1, profiles: [expect.objectContaining({ id: 'shared', scope: 'team' })] })
    expect(team.picked).toBeUndefined()
    const state = store.list(project)
    expect(state.profiles.map((p) => `${p.id}:${p.location}`)).toEqual(['mine:user', 'shared:team'])
    expect(state.profiles[0].updatedAt).toBe('2026-11-26T22:00:00.000Z')
    expect(store.list().profiles.map((p) => p.id)).toEqual(['mine'])
  })

  it('refuses a team profile without a project and a bad profile', () => {
    const store = make()
    expect(() => store.save(entry('shared', 'team'))).toThrow('Profil zespołu należy do projektu')
    expect(() => store.save({ ...entry('x', 'project'), plugins: [{ name: 'X', prompt: '' }] })).toThrow(
      /niepoprawny: profile\.plugins\[0\]\.name/
    )
  })

  it('keeps the pick on the person side and clears it with its profile', () => {
    const store = make()
    store.save(entry('shared', 'team'), project)
    store.pick(project, 'shared')
    expect(store.list(project).picked).toBe('shared')
    expect(fs.readFileSync(path.join(teamRoot(project.path), PROFILES_FILE), 'utf8')).not.toContain('picked')
    expect(() => store.pick(project, 'nope')).toThrow('Nie ma takiego profilu')
    store.remove('shared', project)
    expect(store.list(project)).toMatchObject({ profiles: [], picked: null })
    expect(JSON.parse(fs.readFileSync(path.join(userRoot(), PROFILES_FILE), 'utf8')).picked).toEqual({})
  })

  it('ignores and counts bad entries in both files', () => {
    fs.mkdirSync(userRoot(), { recursive: true })
    fs.writeFileSync(
      path.join(userRoot(), PROFILES_FILE),
      JSON.stringify({ version: 1, profiles: [{ id: 'Bad' }, { ...entry('ok', 'project'), updatedAt: '2026-01-01' }] })
    )
    fs.mkdirSync(teamRoot(project.path), { recursive: true })
    fs.writeFileSync(path.join(teamRoot(project.path), PROFILES_FILE), '{not json')
    const state = make().list(project)
    expect(state.profiles.map((p) => p.id)).toEqual(['ok'])
    expect(state.ignored).toBe(2)
  })

  it('imports with keep or replace, refuses team profiles without a project, and writes nothing on a dry run', () => {
    const store = make()
    store.save(entry('mine', 'project'), project)
    const bundle = JSON.stringify(store.exportBundle(undefined, project))
    const other = createProfilesStore({ userRoot: path.join(tmp, 'other'), now: () => new Date(0) })
    other.save({ ...entry('mine', 'project'), name: 'Old name' })
    expect(other.importBundle(bundle, false)).toEqual({ added: [], replaced: [], kept: ['mine'], problems: [] })
    expect(other.list().profiles[0].name).toBe('Old name')
    expect(other.importBundle(bundle, true, undefined, true)).toMatchObject({ replaced: ['mine'] })
    expect(other.list().profiles[0].name).toBe('Old name')
    other.importBundle(bundle, true)
    expect(other.list().profiles[0].name).toBe('Profile mine')

    store.save(entry('shared', 'team'), project)
    const withTeam = JSON.stringify(store.exportBundle(['shared'], project))
    expect(other.importBundle(withTeam, false).problems).toEqual([
      '1 team profile(s) need an open project whose folder can be written'
    ])
    expect(other.importBundle('{', false).problems).toEqual(['the file is not JSON'])
  })

  it('names the plugins to rebuild with their prompts', () => {
    const store = make()
    store.save(entry('mine', 'project', ['sprint-panel', 'time-log']))
    expect(store.rebuild('mine', [{ name: 'time-log', version: '1.0.0', apiVersion: '^1.0' }])).toEqual([
      { name: 'sprint-panel', prompt: 'Build sprint-panel.', reason: 'missing' }
    ])
  })

  it('treats a team folder behind a symbolic link as absent', () => {
    const outside = path.join(tmp, 'outside')
    fs.mkdirSync(outside, { recursive: true })
    fs.writeFileSync(
      path.join(outside, PROFILES_FILE),
      JSON.stringify({ version: 1, profiles: [{ ...entry('planted', 'team'), updatedAt: '2026-01-01' }] })
    )
    fs.mkdirSync(path.join(project.path, '.skribly'), { recursive: true })
    fs.symlinkSync(outside, teamRoot(project.path), 'dir')
    const store = make()
    expect(store.list(project).profiles).toEqual([])
    expect(() => store.save(entry('shared', 'team'), project)).toThrow('dowiązanie symboliczne')
    expect(fs.readFileSync(path.join(outside, PROFILES_FILE), 'utf8')).toContain('planted')
  })
})
