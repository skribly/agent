/*
 * Tests of the plugin contract (src/shared/plugin-api.ts): a sample manifest of each contribution kind is accepted
 * with its declared permissions, every problem of a bad manifest is listed at once, paths stay inside the plugin,
 * network permissions name hosts and command permissions name programs, and the API range check refuses a plugin
 * built for another major version. The type checks keep the manifest shape stable for plugin authors.
 */
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  CONTRIBUTION_KINDS,
  insidePlugin,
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
