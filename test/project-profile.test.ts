/*
 * Tests the project profile `.skribly/project.json` as the app reads and writes it: the schema checks, the file format
 * of core and agent-skills, an edit that keeps every other field and never writes the detection sidecar, the refusal
 * of a linked profile, and the detection through agent-skills' `project --json` with a fake runner.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  PROFILE_SCHEMA_ID,
  applyProfileEdit,
  profileProblems,
  stringifyProfile,
  type ProjectProfile
} from '../src/shared/project-profile'
import { readProfileView, saveProfileEdit } from '../src/main/services/project-profile'
import { detectProfile, type CliRunner } from '../src/main/services/skills-cli'

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'profile-')))
const fresh = (name: string): string => {
  const dir = path.join(base, name)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}
const profile: ProjectProfile = {
  version: 1,
  name: 'app',
  languages: ['typescript'],
  packageManager: 'pnpm',
  commands: { test: 'pnpm test', lint: 'pnpm lint' },
  conventions: { commitStyle: 'conventional', defaultBranch: 'main' },
  extra: { kept: true }
}

describe('profile schema', () => {
  it('accepts a valid profile and names every field off the schema', () => {
    expect(profileProblems(profile)).toEqual([])
    expect(
      profileProblems({
        version: 2,
        name: '',
        packageManager: 'ant',
        commands: { test: '' },
        conventions: { commitStyle: 'loose' },
        tracker: { url: 'x', projectKey: 'web' }
      })
    ).toEqual(['version', 'name', 'packageManager', 'commands.test', 'conventions.commitStyle', 'tracker'])
    expect(profileProblems([])).toEqual(['profile'])
  })

  it('writes $schema first with two spaces and a final newline', () => {
    const text = stringifyProfile(profile)
    expect(text.startsWith(`{\n  "$schema": "${PROFILE_SCHEMA_ID}",\n  "version": 1,`)).toBe(true)
    expect(text.endsWith('}\n')).toBe(true)
  })

  it('edits only commands and the base branch and refuses unsafe values', () => {
    const next = applyProfileEdit(
      profile,
      { commands: { test: ' pnpm vitest ', lint: '', build: 'pnpm build' }, defaultBranch: 'develop' },
      new Date('2026-12-11T09:00:00Z')
    )
    expect(next).toEqual({
      ...profile,
      commands: { test: 'pnpm vitest', build: 'pnpm build' },
      conventions: { commitStyle: 'conventional', defaultBranch: 'develop' },
      updatedAt: '2026-12-11T09:00:00.000Z'
    })
    expect(() => applyProfileEdit(profile, { commands: { test: 'a\nb' } })).toThrow(/znak sterujący/)
    expect(() => applyProfileEdit(profile, { defaultBranch: '-x' })).toThrow(/gałąź bazową/)
    expect(() => applyProfileEdit(profile, { defaultBranch: 'a..b' })).toThrow(/gałąź bazową/)
  })
})

describe('profile file', () => {
  it('reads a missing, a broken and a valid file', () => {
    const root = fresh('read')
    expect(readProfileView(root)).toMatchObject({ exists: false, problems: [], workflow: false })
    fs.mkdirSync(path.join(root, '.skribly'))
    fs.writeFileSync(path.join(root, '.skribly', 'project.json'), '{ nope')
    expect(readProfileView(root).problems).toEqual(['Plik profilu nie jest poprawnym JSON-em.'])
    fs.writeFileSync(path.join(root, '.skribly', 'project.json'), JSON.stringify({ version: 1, name: 'x', stack: [1] }))
    expect(readProfileView(root).problems).toEqual(['Pole stack nie pasuje do schematu profilu.'])
    fs.mkdirSync(path.join(root, '.tasks'))
    fs.writeFileSync(path.join(root, '.tasks', 'workflow.md'), '# Workflow\n')
    fs.writeFileSync(path.join(root, '.skribly', 'project.json'), stringifyProfile(profile))
    expect(readProfileView(root)).toMatchObject({
      exists: true,
      problems: [],
      workflow: true,
      profile: { name: 'app' }
    })
  })

  it('creates the profile from an edit and keeps unknown fields on the next one, without the sidecar', () => {
    const root = fresh('my-repo')
    const first = saveProfileEdit(root, { commands: { test: 'npm test' } }, new Date('2026-12-11T08:00:00Z'))
    expect(first.profile).toMatchObject({ version: 1, name: 'my-repo', commands: { test: 'npm test' } })
    const file = path.join(root, '.skribly', 'project.json')
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
    fs.writeFileSync(file, stringifyProfile({ ...(raw as ProjectProfile), custom: [1, 2] }))
    saveProfileEdit(root, { defaultBranch: 'main' })
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      custom: [1, 2],
      conventions: { defaultBranch: 'main' }
    })
    expect(fs.readdirSync(path.join(root, '.skribly'))).toEqual(['project.json'])
  })

  it('refuses a linked .skribly folder and leaves the target alone', () => {
    const root = fresh('linked')
    const outside = fresh('outside')
    fs.writeFileSync(path.join(outside, 'project.json'), '{"keep": true}')
    fs.symlinkSync(outside, path.join(root, '.skribly'), 'dir')
    expect(readProfileView(root).problems[0]).toMatch(/dowiązaniem/)
    expect(() => saveProfileEdit(root, { commands: { test: 'x' } })).toThrow(/dowiązaniem/)
    expect(fs.readFileSync(path.join(outside, 'project.json'), 'utf8')).toBe('{"keep": true}')
  })

  it('refuses to edit a profile with errors', () => {
    const root = fresh('broken')
    fs.mkdirSync(path.join(root, '.skribly'))
    fs.writeFileSync(path.join(root, '.skribly', 'project.json'), '{"version": 3}')
    expect(() => saveProfileEdit(root, { commands: { test: 'x' } })).toThrow(/ma błędy/)
  })
})

describe('profile detection', () => {
  it('runs agent-skills project --json for the folder and reads its summary', async () => {
    const run = vi.fn<CliRunner>(async () => ({
      code: 0,
      stdout: JSON.stringify({ profile: {}, written: true, changed: ['commands'], kept: ['name'], skipped: [{}] }),
      stderr: ''
    }))
    const result = await detectProfile({ cli: '/skills/cli/agent-skills.mjs', repo: '/skills', run }, '/repo')
    expect(run).toHaveBeenCalledWith(
      '/skills/cli/agent-skills.mjs',
      ['project', '--project', '/repo', '--json'],
      120_000
    )
    expect(result).toEqual({ written: true, changed: ['commands'], kept: ['name'], skipped: 1 })
  })
})
