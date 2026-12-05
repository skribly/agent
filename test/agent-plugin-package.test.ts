/*
 * Tests of the package @skribly/agent-plugin (scripts/agent-plugin.mjs, packages/agent-plugin): the committed files are
 * what the script writes from the app's own contract, the package entry exports the contract's version, its
 * validation and definePlugin, and a manifest the package accepts is the one the app accepts.
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { differences, PACKAGE_DIR } from '../scripts/agent-plugin.mjs'
import { PLUGIN_API_VERSION, validateManifest } from '../src/shared/plugin-api'

const root = path.resolve(__dirname, '..')

describe('@skribly/agent-plugin', () => {
  it('is generated from the app’s contract and up to date', () => {
    expect(differences(root)).toEqual([])
  })

  it('exports the contract and the SDK helper', async () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, PACKAGE_DIR, 'package.json'), 'utf8'))
    expect(pkg.name).toBe('@skribly/agent-plugin')
    expect(pkg.version.split('.')[0]).toBe(PLUGIN_API_VERSION.split('.')[0])
    const entry = await import(pathToFileURL(path.join(root, PACKAGE_DIR, pkg.main)).href)
    expect(entry.PLUGIN_API_VERSION).toBe(PLUGIN_API_VERSION)
    const plugin = { activate: () => ({}) }
    expect(entry.definePlugin(plugin)).toBe(plugin)
    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, 'test', 'fixtures', 'plugins', 'sprint-panel', 'skribly-plugin.json'), 'utf8')
    )
    expect(entry.validateManifest(manifest)).toEqual(validateManifest(manifest))
  })
})
