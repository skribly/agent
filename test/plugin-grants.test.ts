/*
 * Tests of plugin grants: a grant is accepted only within the manifest's declaration (paths and folders inside them,
 * write only where declared, hosts with their `*.` subdomains, declared programs), every grant beyond it is listed
 * in plain words, and the store on temporary folders keeps the switches on the person's side, refuses a refused
 * plugin and an undeclared grant, turns a plugin off and marks it changed when any file of its folder changes, leaves
 * out kept grants the updated manifest no longer declares, keeps the grants when disabled and drops them when
 * forgotten, ignores bad entries, and gives no digest to a folder with a symbolic link.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginPermission } from '../src/shared/plugin-api'
import { checkGrants, coveredBy, describeGrant } from '../src/shared/plugin-grants'
import { discoverPlugins, type FoundPlugin } from '../src/main/services/plugin-discovery'
import { createGrantsStore, digestPlugin, GRANTS_FILE } from '../src/main/services/plugin-grants-store'
import { writablePaths } from '../src/shared/plugin-permissions'

const declared: PluginPermission[] = [
  { kind: 'files', paths: ['data'], write: true },
  { kind: 'files', paths: ['cache'], write: false },
  { kind: 'network', hosts: ['*.atlassian.net', 'api.github.com'] },
  { kind: 'commands', programs: ['git'] }
]

describe('coveredBy and checkGrants', () => {
  it('accepts what is declared or less', () => {
    expect(coveredBy({ kind: 'files', paths: ['data/sprints'], write: true }, declared)).toBe(true)
    expect(coveredBy({ kind: 'files', paths: ['cache'], write: false }, declared)).toBe(true)
    expect(coveredBy({ kind: 'network', hosts: ['acme.atlassian.net'] }, declared)).toBe(true)
    expect(coveredBy({ kind: 'network', hosts: ['api.github.com'] }, declared)).toBe(true)
    expect(coveredBy({ kind: 'commands', programs: ['git'] }, declared)).toBe(true)
  })

  it('lists every grant beyond the declaration in plain words', () => {
    const problems = checkGrants(
      [
        { kind: 'files', paths: ['cache'], write: true },
        { kind: 'files', paths: ['database'], write: false },
        { kind: 'network', hosts: ['evil.net'] },
        { kind: 'commands', programs: ['git', 'curl'] },
        { kind: 'network', hosts: ['github.com'] },
        { kind: 'network', hosts: ['atlassian.net'] }
      ],
      declared
    )
    expect(problems).toEqual([
      'grant 1 (read and write files in cache) is not declared by the plugin',
      'grant 2 (read files in database) is not declared by the plugin',
      'grant 3 (connect to evil.net) is not declared by the plugin',
      'grant 4 (run git, curl) is not declared by the plugin',
      'grant 5 (connect to github.com) is not declared by the plugin',
      'grant 6 (connect to atlassian.net) is not declared by the plugin'
    ])
    expect(describeGrant({ kind: 'network', hosts: ['a.pl', 'b.pl'] })).toBe('connect to a.pl, b.pl')
  })
})

let tmp: string
let base: string

const plant = (name: string, permissions: PluginPermission[] = declared): void => {
  const folder = path.join(base, name)
  fs.mkdirSync(path.join(folder, 'dist'), { recursive: true })
  fs.writeFileSync(
    path.join(folder, 'skribly-plugin.json'),
    JSON.stringify({
      name,
      displayName: 'Sprint panel',
      version: '0.1.0',
      description: 'Shows the current sprint.',
      apiVersion: '^1.0',
      main: 'dist/index.mjs',
      permissions,
      contributes: { views: [{ id: 'sprint', title: 'Sprint' }] }
    })
  )
  fs.writeFileSync(path.join(folder, 'dist', 'index.mjs'), 'export default {}\n')
  fs.mkdirSync(path.join(folder, 'views'), { recursive: true })
  fs.writeFileSync(path.join(folder, 'views', 'sprint.html'), '<!doctype html><p>Sprint</p>\n')
}

const found = (name: string): FoundPlugin => {
  const hit = discoverPlugins(base).find((p) => p.name === name)
  if (!hit) throw new Error(`no plugin ${name}`)
  return hit
}
const digestOf = (name: string): string | null => {
  const hit = found(name)
  return digestPlugin(hit.folder, hit.ok ? writablePaths(hit.manifest.permissions) : [])
}
const make = () => createGrantsStore({ userRoot: base, now: () => new Date('2026-11-26T22:00:00Z') })
const grant: PluginPermission[] = [{ kind: 'network', hosts: ['acme.atlassian.net'] }]

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'grants-'))
  base = path.join(tmp, 'extensions')
  fs.mkdirSync(base, { recursive: true })
})

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('grants store', () => {
  it('starts with everything off and enables only declared grants', () => {
    plant('sprint-panel')
    const store = make()
    expect(store.state([found('sprint-panel')])).toEqual([
      expect.objectContaining({ name: 'sprint-panel', enabled: false, changed: false, granted: [] })
    ])
    expect(() =>
      store.enable(found('sprint-panel'), [{ kind: 'commands', programs: ['curl'] }], digestOf('sprint-panel'))
    ).toThrow(/nie deklaruje tych uprawnień: grant 1 \(run curl\)/)
    const state = store.enable(found('sprint-panel'), grant, digestOf('sprint-panel'))
    expect(state).toMatchObject({ enabled: true, changed: false, granted: grant })
    expect(fs.existsSync(path.join(base, GRANTS_FILE))).toBe(true)
    expect(fs.readdirSync(path.join(base, 'sprint-panel')).toSorted()).toEqual(['dist', 'skribly-plugin.json', 'views'])
  })

  it('turns a plugin off and marks it changed when any file changes', () => {
    plant('sprint-panel')
    const store = make()
    store.enable(found('sprint-panel'), grant, digestOf('sprint-panel'))
    fs.writeFileSync(path.join(base, 'sprint-panel', 'dist', 'extra.mjs'), 'export const x = 1\n')
    expect(store.state([found('sprint-panel')])[0]).toMatchObject({ enabled: false, changed: true, granted: grant })
    store.enable(found('sprint-panel'), grant, digestOf('sprint-panel'))
    expect(store.state([found('sprint-panel')])[0]).toMatchObject({ enabled: true, changed: false })
  })

  it('leaves out kept grants that the updated manifest no longer declares', () => {
    plant('sprint-panel')
    const store = make()
    store.enable(found('sprint-panel'), [...grant, { kind: 'commands', programs: ['git'] }], digestOf('sprint-panel'))
    plant('sprint-panel', [{ kind: 'network', hosts: ['*.atlassian.net'] }])
    expect(store.state([found('sprint-panel')])[0]).toMatchObject({ enabled: false, changed: true, granted: grant })
  })

  it('keeps the grants when disabled and drops them when forgotten', () => {
    plant('sprint-panel')
    const store = make()
    store.enable(found('sprint-panel'), grant, digestOf('sprint-panel'))
    store.disable('sprint-panel')
    expect(store.state([found('sprint-panel')])[0]).toMatchObject({ enabled: false, granted: grant })
    store.forget('sprint-panel')
    expect(store.state([found('sprint-panel')])[0]).toMatchObject({ enabled: false, granted: [] })
  })

  it('refuses a refused plugin and ignores bad entries', () => {
    plant('sprint-panel')
    fs.rmSync(path.join(base, 'sprint-panel', 'dist', 'index.mjs'))
    expect(() => make().enable(found('sprint-panel'), [], digestOf('sprint-panel'))).toThrow(
      'Tej wtyczki nie można włączyć'
    )
    fs.writeFileSync(
      path.join(base, GRANTS_FILE),
      JSON.stringify({
        plugins: {
          'sprint-panel': { enabled: true, granted: [{ kind: 'network', hosts: ['not a host'] }], digest: 'x' },
          '../escape': { enabled: true, granted: [], digest: 'a'.repeat(64), changedAt: '' }
        }
      })
    )
    expect(make().state([found('sprint-panel')])[0]).toMatchObject({ enabled: false, changed: false, granted: [] })
  })

  it('gives no digest to a folder with a symbolic link', () => {
    plant('sprint-panel')
    const outside = path.join(tmp, 'outside.txt')
    fs.writeFileSync(outside, 'secret\n')
    fs.symlinkSync(outside, path.join(base, 'sprint-panel', 'dist', 'link.txt'))
    expect(digestPlugin(path.join(base, 'sprint-panel'))).toBeNull()
    expect(() => make().enable(found('sprint-panel'), [], digestOf('sprint-panel'))).toThrow(
      'Folderu tej wtyczki nie da się sprawdzić'
    )
  })
})
