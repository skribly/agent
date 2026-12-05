/*
 * Tests of the plugin contract (src/shared/plugin-api.ts): a sample manifest of each contribution kind is accepted
 * with its declared permissions, every problem of a bad manifest is listed at once, paths stay inside the plugin,
 * network permissions name hosts and command permissions name programs, and the API range check refuses a plugin
 * built for another major version. A writable data path may not overlap the manifest, the entry, a page or a language
 * file in any spelling a case-insensitive file system treats as the same. The type checks keep the manifest shape
 * stable for plugin authors.
 */
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  CONTRIBUTION_KINDS,
  foldPath,
  insidePlugin,
  isDataPath,
  PLUGIN_API_VERSION,
  supportsApi,
  validateManifest,
  type PluginManifest,
  type PluginPermission
} from '../src/shared/plugin-api'

const base = {
  name: 'sprint-panel',
  displayName: 'Sprint panel',
  version: '0.1.0',
  description: 'Shows the current sprint next to the tasks.',
  apiVersion: '^1.0',
  main: 'dist/index.mjs'
}

const SAMPLES: Record<(typeof CONTRIBUTION_KINDS)[number], unknown[]> = {
  views: [{ id: 'sprint', title: 'Sprint' }],
  commands: [{ id: 'sprint.refresh', title: 'Refresh the sprint' }],
  settingsSections: [{ id: 'sprint.settings', title: 'Sprint' }],
  taskHooks: [{ event: 'stageChanged' }],
  trackerHooks: [{ event: 'commentAdded' }],
  pipelineSteps: [{ id: 'e2e', title: 'Run our e2e' }],
  auditRules: [{ id: 'api-naming', title: 'API names in kebab case', severity: 'medium' }],
  statusItems: [{ id: 'sprint.days', title: 'Days left' }],
  languages: [{ code: 'pt-BR', file: 'i18n/pt-BR.json' }]
}

describe('plugin manifest', () => {
  it('accepts a sample plugin of each kind', () => {
    for (const kind of CONTRIBUTION_KINDS) {
      const result = validateManifest({ ...base, contributes: { [kind]: SAMPLES[kind] } })
      expect(result.ok ? kind : `${kind}: ${result.problems.join('; ')}`).toBe(kind)
      expect(result.ok ? result.manifest.contributes[kind] : []).toHaveLength(1)
    }
  })

  it('keeps the declared permissions and nothing else', () => {
    const result = validateManifest({
      ...base,
      permissions: [
        { kind: 'files', paths: ['docs/**'] },
        { kind: 'network', hosts: ['api.example.com', '*.atlassian.net'] },
        { kind: 'commands', programs: ['npm'] }
      ],
      contributes: { views: SAMPLES.views }
    })
    expect(result).toMatchObject({
      ok: true,
      manifest: {
        permissions: [
          { kind: 'files', paths: ['docs/**'], write: false },
          { kind: 'network', hosts: ['api.example.com', '*.atlassian.net'] },
          { kind: 'commands', programs: ['npm'] }
        ]
      }
    })
  })

  it('lists every problem of a bad manifest at once', () => {
    const result = validateManifest({
      name: 'Bad Name',
      version: '1',
      apiVersion: '^2.0',
      main: '../escape.js',
      permissions: [
        { kind: 'network', hosts: ['http://x.com', 'localhost'] },
        { kind: 'files', paths: ['/etc/passwd'] },
        { kind: 'commands', programs: ['rm -rf'] },
        { kind: 'camera' }
      ],
      contributes: {
        views: [
          { id: 'a', title: 'A' },
          { id: 'a', title: 'Again' }
        ],
        auditRules: [{ id: 'r', title: 'R', severity: 'huge' }],
        widgets: []
      }
    })
    expect(result.ok).toBe(false)
    const problems = result.ok ? [] : result.problems
    for (const part of [
      'name must be',
      'displayName',
      'version must be',
      'description',
      'does not include the API',
      'main must be',
      'permissions[0].hosts',
      'permissions[1].paths',
      'permissions[2].programs',
      'permissions[3].kind',
      'used twice',
      'severity',
      'contributes.widgets'
    ])
      expect(problems.some((p) => p.includes(part)) ? part : `missing: ${part}`).toBe(part)
  })

  it('refuses a manifest that is not an object or contributes nothing', () => {
    expect(validateManifest('x')).toEqual({ ok: false, problems: ['the manifest is not a JSON object'] })
    expect(validateManifest(base)).toEqual({ ok: false, problems: ['contributes is empty'] })
  })

  it('keeps every path inside the plugin', () => {
    for (const ok of ['index.mjs', 'dist/a.js', 'docs/**']) expect(insidePlugin(ok)).toBe(true)
    for (const bad of ['', '/abs', '../up', 'a/../../b', 'a\\b', 'C:/x', 'a//b']) expect(insidePlugin(bad)).toBe(false)
  })
})

const withData = (paths: string[], extra: Record<string, unknown> = {}) =>
  validateManifest({
    ...base,
    permissions: [{ kind: 'files', paths, write: true }],
    contributes: { commands: [{ id: 'run', title: 'Run' }] },
    ...extra
  })

describe('writable data paths against code paths', () => {
  it('refuses an entry, a page or a language file inside a data path in any spelling', () => {
    for (const [paths, extra] of [
      [['dist'], {}],
      [['DIST'], {}],
      [['Dist.'], {}],
      [['data'], { main: 'Data/index.mjs' }],
      [['data '], { main: 'data/index.mjs' }],
      [['i18n'], { contributes: { languages: [{ code: 'pl', file: 'I18N/pl.json' }] } }],
      [['Views'], { contributes: { views: [{ id: 'board', title: 'Board' }] } }],
      [['dan\u00e9'], { main: 'dane\u0301/index.mjs' }]
    ] as const) {
      const checked = withData([...paths], extra)
      const problems = checked.ok ? [] : checked.problems
      expect({ paths, overlap: problems.some((p) => p.includes('lies in a writable data path')) }).toEqual({
        paths,
        overlap: true
      })
    }
  })

  it('keeps data that only shares a prefix with code', () => {
    expect(withData(['dist-data']).ok).toBe(true)
    expect(withData(['data'], { main: 'database/index.mjs' }).ok).toBe(true)
  })

  it('folds case, Unicode form and trailing dots or spaces the way the file systems do', () => {
    expect(foldPath('Dane\u0301. /X.mjs ')).toBe(foldPath('dan\u00e9/x.mjs'))
    const data: PluginPermission[] = [{ kind: 'files', paths: ['data'], write: true }]
    for (const file of ['DATA/x', 'Data./x', 'data /x', 'data']) expect(isDataPath(data, file)).toBe(true)
    for (const file of ['database/x', 'lib/data', 'x']) expect(isDataPath(data, file)).toBe(false)
    expect(isDataPath([{ kind: 'files', paths: ['data'], write: false }], 'data/x')).toBe(false)
    const slashed: PluginPermission[] = [{ kind: 'files', paths: ['Data/'], write: true }]
    for (const file of ['data/x', 'DATA/x', 'data']) expect(isDataPath(slashed, file)).toBe(true)
    expect(isDataPath(slashed, 'database/x')).toBe(false)
  })

  it('refuses a dot segment in a path', () => {
    for (const bad of ['.', './index.mjs', 'a/./b']) expect(insidePlugin(bad)).toBe(false)
  })
})

describe('API version range', () => {
  it('takes caret, tilde, at-least and exact ranges', () => {
    expect(PLUGIN_API_VERSION).toBe('1.0.0')
    expect(supportsApi('^1.0')).toBe(true)
    expect(supportsApi('^1.0', '1.4.2')).toBe(true)
    expect(supportsApi('^1.2', '1.1.0')).toBe(false)
    expect(supportsApi('^2.0', '1.9.9')).toBe(false)
    expect(supportsApi('~1.0', '1.0.7')).toBe(true)
    expect(supportsApi('~1.0', '1.1.0')).toBe(false)
    expect(supportsApi('1.0', '1.0.3')).toBe(true)
    expect(supportsApi('1.0.0', '1.0.1')).toBe(false)
    expect(supportsApi('1', '1.8.0')).toBe(true)
    expect(supportsApi('>=1.0', '3.0.0')).toBe(true)
    expect(supportsApi('latest')).toBe(false)
  })
})

describe('types for plugin authors', () => {
  it('keep the manifest shape', () => {
    expectTypeOf<PluginManifest['contributes']['auditRules'][number]['severity']>().toEqualTypeOf<
      'low' | 'medium' | 'high' | 'critical'
    >()
    expectTypeOf<PluginPermission['kind']>().toEqualTypeOf<'files' | 'network' | 'commands'>()
    expectTypeOf<keyof PluginManifest['contributes']>().toEqualTypeOf<(typeof CONTRIBUTION_KINDS)[number]>()
  })
})
