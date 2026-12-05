/*
 * Tests of plugins across an update of the app (.docs/adr/0005-extension-runtime-and-review.md, "Updates"): which plugin
 * API ranges this app runs and the plain reason for the rest, the qualified ids and the built-in that wins a clash, the
 * forward migration of the app's own extension files (with a backup, idempotent, a newer format left alone), and a
 * simulated update over fixture plugins: one that is fine and stays enabled through a grants file in the old format,
 * one built for an old API (switched off with its reason), one whose entry clashes with a built-in (hidden and logged),
 * a manifest without apiVersion and junk in the extensions folder; the list never throws and no plugin folder changes.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  apiChangesText,
  apiFit,
  BUILTIN_IDS,
  DEFAULT_API_RANGE,
  incompatibleReason,
  qualifiedId,
  visibleContributions
} from '../src/shared/plugin-compat'
import { PLUGIN_API_VERSION, validateManifest } from '../src/shared/plugin-api'
import { migrateExtensionData, REPOS_LAYOUT } from '../src/main/services/extension-migrate'
import { createPluginService } from '../src/main/services/plugins'
import { digestPlugin } from '../src/main/services/plugin-grants-store'
import type { PluginGit } from '../src/main/services/plugin-git'

let dir = ''
let extensions = ''
let repos = ''

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-update-'))
  extensions = path.join(dir, 'extensions')
  repos = path.join(dir, 'plugin-repos')
  fs.mkdirSync(extensions)
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

function plant(name: string, manifest: Record<string, unknown>): string {
  const folder = path.join(extensions, name)
  fs.mkdirSync(folder, { recursive: true })
  const full = {
    name,
    displayName: name,
    version: '1.0.0',
    description: `The ${name} plugin.`,
    apiVersion: '^1.0',
    main: 'index.mjs',
    permissions: [],
    contributes: { commands: [{ id: 'hello', title: 'Hello' }] },
    ...manifest
  }
  for (const key of Object.keys(manifest))
    if (manifest[key] === undefined) delete (full as Record<string, unknown>)[key]
  fs.writeFileSync(path.join(folder, 'skribly-plugin.json'), JSON.stringify(full))
  fs.writeFileSync(
    path.join(folder, 'index.mjs'),
    "export default { activate() { return { commands: { hello: () => 'hi' } } } }\n"
  )
  return folder
}

const service = () =>
  createPluginService({
    base: extensions,
    start: () => {
      throw new Error('no plugin starts in this test')
    },
    request: async () => ({ status: 200, headers: {}, text: '' }),
    run: async () => ({ code: 0, stdout: '', stderr: '' }),
    git: {} as PluginGit,
    language: () => 'en',
    trash: async () => undefined
  })

describe('plugin API compatibility', () => {
  it('runs the current API, refuses older and newer ones with a plain reason, and defaults a missing range', () => {
    expect(apiFit('^1.0')).toBe('current')
    expect(apiFit(undefined)).toBe('current')
    expect(DEFAULT_API_RANGE).toBe('^1.0')
    expect(apiFit('^0.9')).toBe('too-old')
    expect(apiFit('0.5.0')).toBe('too-old')
    expect(apiFit('^2.0')).toBe('too-new')
    expect(apiFit('nonsense')).toBe('unreadable')
    expect(incompatibleReason('too-old', '^0.9')).toMatch(/built for an older Agent.*needs an update/)
    expect(incompatibleReason('too-new', '^2.0')).toMatch(/built for a newer Agent.*update Skribly Agent/)
    expect(incompatibleReason('current', '^1.0')).toBeUndefined()
    expect(apiChangesText()).toContain(`API ${PLUGIN_API_VERSION}`)
  })

  it('accepts a manifest without apiVersion as the current API', () => {
    const result = validateManifest({
      name: 'no-range',
      displayName: 'No range',
      version: '1.0.0',
      description: 'x',
      main: 'index.mjs',
      contributes: { commands: [{ id: 'a', title: 'A' }] }
    })
    expect(result.ok && result.manifest.apiVersion).toBe('^1.0')
  })

  it('qualifies ids by the plugin name and lets a built-in win a clash', () => {
    expect(qualifiedId('sprint', 'refresh')).toBe('sprint.refresh')
    expect(BUILTIN_IDS.has('skribly.settings')).toBe(true)
    const contributes = validateManifest({
      name: 'skribly',
      displayName: 'Clash',
      version: '1.0.0',
      description: 'x',
      main: 'index.mjs',
      contributes: {
        commands: [
          { id: 'settings', title: 'Settings' },
          { id: 'own', title: 'Own' }
        ],
        views: [{ id: 'home', title: 'Home' }]
      }
    })
    if (!contributes.ok) throw new Error(contributes.problems.join())
    const shown = visibleContributions('skribly', contributes.manifest.contributes)
    expect(shown.contributes.commands.map((c) => c.id)).toEqual(['own'])
    expect(shown.contributes.views).toEqual([])
    expect(shown.hidden.map((h) => h.qualified).toSorted()).toEqual(['skribly.home', 'skribly.settings'])
    expect(visibleContributions('sprint', contributes.manifest.contributes).hidden).toEqual([])
  })
})

describe('migration of the extension files', () => {
  it('moves an old grants file forward with a backup and is idempotent', () => {
    const file = path.join(extensions, 'plugin-grants.json')
    const old = { alpha: { enabled: true, granted: [], digest: 'a'.repeat(64), changedAt: '2026-12-01T00:00:00.000Z' } }
    fs.writeFileSync(file, JSON.stringify(old))
    const first = migrateExtensionData({ extensions, repos })
    expect(first.migrated).toEqual(['plugin-grants.json 0 -> 1'])
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ version: 1, plugins: old })
    expect(JSON.parse(fs.readFileSync(`${file}.v0.bak`, 'utf8'))).toEqual(old)
    const again = migrateExtensionData({ extensions, repos })
    expect(again).toEqual({ migrated: [], notes: [] })
  })

  it('moves index.json to format 2, marks the repositories layout and leaves newer or broken files alone', () => {
    fs.writeFileSync(path.join(extensions, 'index.json'), JSON.stringify({ version: 1, items: [{ id: 'x' }] }))
    fs.mkdirSync(path.join(repos, 'alpha.git'), { recursive: true })
    const report = migrateExtensionData({ extensions, repos })
    expect(report.migrated).toEqual(['index.json 1 -> 2', 'plugin-repos 0 -> 1'])
    expect(JSON.parse(fs.readFileSync(path.join(extensions, 'index.json'), 'utf8'))).toEqual({
      version: 2,
      items: [{ id: 'x' }],
      enabled: {}
    })
    expect(JSON.parse(fs.readFileSync(path.join(repos, REPOS_LAYOUT), 'utf8'))).toEqual({ version: 1 })
    expect(fs.existsSync(path.join(repos, 'alpha.git'))).toBe(true)

    const newer = JSON.stringify({ version: 9, plugins: {} })
    fs.writeFileSync(path.join(extensions, 'plugin-grants.json'), newer)
    fs.writeFileSync(path.join(extensions, 'index.json'), '{ broken')
    const left = migrateExtensionData({ extensions, repos })
    expect(left.migrated).toEqual([])
    expect(left.notes.join('\n')).toMatch(/format 9, newer than this app/)
    expect(left.notes.join('\n')).toMatch(/index.json is not readable JSON/)
    expect(fs.readFileSync(path.join(extensions, 'plugin-grants.json'), 'utf8')).toBe(newer)
  })
})

describe('a simulated update', () => {
  it('ends every fixture plugin in the right state and never throws', async () => {
    const fine = plant('fine', {})
    plant('old-api', { apiVersion: '^0.9' })
    plant('skribly', {
      contributes: {
        commands: [
          { id: 'settings', title: 'Settings' },
          { id: 'mine', title: 'Mine' }
        ]
      }
    })
    plant('no-range', { apiVersion: undefined })
    fs.writeFileSync(path.join(extensions, 'stray-file.txt'), 'x')
    fs.mkdirSync(path.join(extensions, 'broken'))
    fs.writeFileSync(path.join(extensions, 'broken', 'skribly-plugin.json'), '{ not json')

    const digest = digestPlugin(fine)
    const oldGrants = {
      fine: { enabled: true, granted: [], digest, changedAt: '2026-12-01T00:00:00.000Z' },
      'old-api': { enabled: true, granted: [], digest: 'b'.repeat(64), changedAt: '2026-12-01T00:00:00.000Z' }
    }
    fs.writeFileSync(path.join(extensions, 'plugin-grants.json'), JSON.stringify(oldGrants))
    const before = Object.fromEntries(
      ['fine', 'old-api', 'skribly', 'no-range'].map((n) => [n, digestPlugin(path.join(extensions, n))])
    )

    expect(migrateExtensionData({ extensions, repos }).migrated).toContain('plugin-grants.json 0 -> 1')
    const list = await service().list()
    const byName = Object.fromEntries(list.map((p) => [p.name, p]))

    expect(byName.fine).toMatchObject({ ok: true, enabled: true, changed: false })
    expect(byName['old-api']).toMatchObject({ ok: false, enabled: false })
    expect(byName['old-api'].incompatible).toMatch(/built for an older Agent/)
    expect(byName['old-api'].problems[0]).toBe(byName['old-api'].incompatible)
    expect(byName.skribly.ok).toBe(true)
    expect(byName.skribly.hidden).toEqual(['skribly.settings'])
    expect(byName.skribly.manifest?.contributes.commands.map((c) => c.id)).toEqual(['mine'])
    expect(byName.skribly.log.map((l) => l.message).join('\n')).toMatch(/skribly.settings is a built-in id/)
    expect(byName['no-range']).toMatchObject({ ok: true })
    expect(byName.broken).toMatchObject({ ok: false })
    expect(byName.broken.incompatible).toBeUndefined()

    const after = Object.fromEntries(
      ['fine', 'old-api', 'skribly', 'no-range'].map((n) => [n, digestPlugin(path.join(extensions, n))])
    )
    expect(after).toEqual(before)
    await expect(service().invoke('skribly', 'commands', 'settings')).rejects.toThrow(/ukryte/)
  })
})
