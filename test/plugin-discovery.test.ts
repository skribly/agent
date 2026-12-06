/*
 * Tests of the plugin discovery (src/main/services/plugin-discovery.ts) on temporary folders: a valid plugin is
 * ready with its typed manifest, the store of the Extensions tab and folders without a manifest are not plugins, and
 * a plugin is refused with every problem when its manifest is broken or invalid, its folder name differs from its
 * name, its entry or language file is missing or not texts, an entry, page or language file is named in another case
 * or Unicode form than on disk (checked where the file system treats them as the same), or its folder, manifest or
 * entry is a symbolic link. The
 * files outside the extensions folder are never read.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { discoverPlugins } from '../src/main/services/plugin-discovery'

let tmp: string
let base: string

const manifest = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  displayName: 'Sprint panel',
  version: '0.1.0',
  description: 'Shows the current sprint next to the tasks.',
  apiVersion: '^1.0',
  main: 'dist/index.mjs',
  contributes: {
    views: [{ id: 'sprint', title: 'Sprint' }],
    languages: [{ code: 'pt-BR', file: 'i18n/pt-BR.json' }]
  },
  ...extra
})

function plant(name: string, files: Record<string, string>): string {
  const folder = path.join(base, name)
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true })
    fs.writeFileSync(path.join(folder, file), body)
  }
  return folder
}

const valid = (name: string, extra: Record<string, unknown> = {}) => ({
  'skribly-plugin.json': JSON.stringify(manifest(name, extra)),
  'dist/index.mjs': 'export default {}\n',
  'views/sprint.html': '<!doctype html><p>Sprint</p>\n',
  'i18n/pt-BR.json': JSON.stringify({ 'sprint.title': 'Sprint' })
})

const problemsOf = (name: string): string[] => {
  const found = discoverPlugins(base).find((plugin) => plugin.name === name)
  return found && !found.ok ? found.problems : []
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugins-'))
  base = path.join(tmp, 'data', 'extensions')
  fs.mkdirSync(base, { recursive: true })
})

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('plugin discovery', () => {
  it('finds nothing when the folder is missing or holds only the Extensions store', () => {
    expect(discoverPlugins(path.join(tmp, 'nowhere'))).toEqual([])
    fs.writeFileSync(path.join(base, 'index.json'), '{"additions":[]}')
    plant('skills', { 'one/SKILL.md': '# one', 'skribly-plugin.json': '{}' })
    plant('notes', { 'README.md': '# not a plugin' })
    plant('.hidden', valid('hidden'))
    expect(discoverPlugins(base)).toEqual([])
  })

  it('reports a valid plugin ready with its typed manifest, sorted by name', () => {
    plant('sprint-panel', valid('sprint-panel'))
    plant('audit-extra', valid('audit-extra'))
    const found = discoverPlugins(base)
    expect(found.map((plugin) => [plugin.name, plugin.ok])).toEqual([
      ['audit-extra', true],
      ['sprint-panel', true]
    ])
    const sprint = found[1]
    expect(sprint.folder).toBe(path.join(base, 'sprint-panel'))
    expect(sprint.ok && sprint.manifest.contributes.views).toEqual([{ id: 'sprint', title: 'Sprint' }])
  })

  it("refuses a plugin that declares dependencies or carries node_modules: plugins can't install packages", () => {
    const reason = "plugins can't install packages; copy the code into the plugin"
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'])
      plant(`deps-${field.toLowerCase()}`, {
        ...valid(`deps-${field.toLowerCase()}`),
        'package.json': JSON.stringify({ name: 'x', [field]: { 'left-pad': '^1.3.0' } })
      })
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'])
      expect(problemsOf(`deps-${field.toLowerCase()}`)).toEqual([`package.json ${field} (left-pad): ${reason}`])
    plant('with-modules', { ...valid('with-modules'), 'node_modules/left-pad/index.js': 'module.exports = 1\n' })
    plant('deep-modules', { ...valid('deep-modules'), 'vendor/lib/node_modules/x/index.js': '' })
    expect(problemsOf('with-modules')).toEqual([`node_modules: ${reason}`])
    expect(problemsOf('deep-modules')).toEqual([`vendor/lib/node_modules: ${reason}`])
    plant('sdk-only', {
      ...valid('sdk-only'),
      'package.json': JSON.stringify({
        type: 'module',
        scripts: { test: 'node --test' },
        devDependencies: { '@skribly/agent-plugin': '^1.0.0' }
      }),
      'vendor/tiny-lib.mjs': 'export const x = 1\n'
    })
    expect(discoverPlugins(base).find((p) => p.name === 'sdk-only')?.ok).toBe(true)
    plant('bad-package', { ...valid('bad-package'), 'package.json': '{ nope' })
    expect(problemsOf('bad-package')).toEqual(['package.json is not valid JSON'])
  })

  it('refuses a broken or invalid manifest with every problem', () => {
    plant('broken', { 'skribly-plugin.json': '{ not json' })
    plant('invalid', { 'skribly-plugin.json': JSON.stringify({ name: 'invalid', apiVersion: '^2.0' }) })
    expect(problemsOf('broken')).toEqual(['skribly-plugin.json is not valid JSON'])
    const invalid = problemsOf('invalid')
    expect(invalid[0]).toMatch(/^built for a newer Agent \(plugin API \^2\.0\)/)
    expect(invalid).toContain('contributes is empty')
    expect(invalid.length).toBeGreaterThan(3)
  })

  it('refuses a plugin whose folder, entry or language files do not match the manifest', () => {
    plant('renamed', valid('other-name'))
    const { 'dist/index.mjs': _main, ...noMain } = valid('no-main')
    plant('no-main', noMain)
    plant('bad-language', { ...valid('bad-language'), 'i18n/pt-BR.json': JSON.stringify({ nested: { a: 'b' } }) })
    expect(problemsOf('renamed')).toEqual(['the folder is "renamed" but the manifest names "other-name"'])
    expect(problemsOf('no-main')).toEqual(['main dist/index.mjs is missing'])
    expect(problemsOf('bad-language')).toEqual(['language file i18n/pt-BR.json must map keys to texts'])
  })

  it('refuses an entry, page or language file named in another case or Unicode form than on disk', () => {
    const probe = path.join(tmp, 'CaseProbe')
    fs.mkdirSync(probe)
    const caseBlind = fs.existsSync(path.join(tmp, 'caseprobe'))
    plant('case-main', { ...valid('case-main', { main: 'Dist/index.mjs' }) })
    const { 'views/sprint.html': _page, ...noPage } = valid('case-page')
    plant('case-page', { ...noPage, 'views/Sprint.html': '' })
    const nfc = 'caf\u00e9.mjs'
    plant('form-main', { ...valid('form-main', { main: `dist/${nfc}` }), [`dist/${nfc}`]: 'export default {}\n' })
    fs.writeFileSync(
      path.join(base, 'form-main', 'skribly-plugin.json'),
      JSON.stringify(manifest('form-main', { main: 'dist/cafe\u0301.mjs' }))
    )
    const nfdOpens = fs.existsSync(path.join(base, 'form-main', 'dist', 'cafe\u0301.mjs'))
    const exact = 'differs from the name on disk only by case or Unicode form; use the exact name'
    expect(problemsOf('case-main')).toEqual(
      caseBlind ? [`Dist/index.mjs ${exact}`] : ['main Dist/index.mjs is missing']
    )
    expect(problemsOf('case-page')).toEqual(
      caseBlind ? [`views/sprint.html ${exact}`] : ['page views/sprint.html is missing']
    )
    expect(problemsOf('form-main')).toEqual(
      nfdOpens ? ['dist/cafe\u0301.mjs ' + exact] : ['main dist/cafe\u0301.mjs is missing']
    )
  })

  it('refuses symbolic links for the folder, the manifest and the entry, and reads nothing outside', () => {
    const outside = path.join(tmp, 'outside')
    fs.mkdirSync(path.join(outside, 'dist'), { recursive: true })
    fs.writeFileSync(path.join(outside, 'skribly-plugin.json'), JSON.stringify(manifest('linked-folder')))
    fs.writeFileSync(path.join(outside, 'dist', 'index.mjs'), 'export default {}\n')
    fs.symlinkSync(outside, path.join(base, 'linked-folder'), 'dir')
    const folder = plant('linked-manifest', { 'dist/index.mjs': 'export default {}\n' })
    fs.symlinkSync(path.join(outside, 'skribly-plugin.json'), path.join(folder, 'skribly-plugin.json'))
    const { 'dist/index.mjs': _main, ...rest } = valid('linked-main')
    const main = plant('linked-main', rest)
    fs.mkdirSync(path.join(main, 'dist'))
    fs.symlinkSync(path.join(outside, 'dist', 'index.mjs'), path.join(main, 'dist', 'index.mjs'))
    expect(problemsOf('linked-folder')).toEqual([
      'a path of the plugin goes through a symbolic link or leaves its folder'
    ])
    expect(problemsOf('linked-manifest')).toEqual([
      'skribly-plugin.json is not readable: a symbolic link, outside the plugin or larger than 64 KB'
    ])
    expect(problemsOf('linked-main')).toEqual([
      'main dist/index.mjs: a path of the plugin goes through a symbolic link or leaves its folder'
    ])
  })
})
