/*
 * Plugins across an app update, in the built app (.docs/adr/0005-extension-runtime-and-review.md, "Updates"). The data
 * folder is seeded as an older Agent left it: a fine plugin that was enabled, a plugin built for an old plugin API, a
 * plugin whose command has the qualified id of a built-in, a grants file in the old format, a broken manifest and a
 * stray file. The app starts; the grants file is moved forward with a backup; the fine plugin is still enabled (its
 * folder digest did not change); the old one is switched off with its plain reason and offers "Update for this
 * version", which opens the change form with the reason and the API changes and starts nothing by itself; the
 * clashing entry is hidden and named. The page passes axe.
 * Run: npm run build, then SKRIBLY_E2E_QUIET=1 npm run test:e2e -- extend-update
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { digestPlugin } from '../../src/main/services/plugin-grants-store'
import { launchApp, openView, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

let launched: Launched
let dir = ''

function plant(base: string, name: string, manifest: Record<string, unknown>): string {
  const folder = path.join(base, 'extensions', name)
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(
    path.join(folder, 'skribly-plugin.json'),
    JSON.stringify({
      name,
      displayName: name,
      version: '1.0.0',
      description: `The ${name} plugin.`,
      apiVersion: '^1.0',
      main: 'index.mjs',
      permissions: [],
      contributes: { commands: [{ id: 'hello', title: 'Hello' }] },
      ...manifest
    })
  )
  fs.writeFileSync(path.join(folder, 'index.mjs'), 'export default { activate() { return { commands: {} } } }\n')
  return folder
}

test.beforeAll(async () => {
  launched = await launchApp((data) => {
    dir = data
    const fine = plant(data, 'fine', {})
    plant(data, 'old-api', { apiVersion: '^0.9' })
    plant(data, 'skribly', {
      contributes: {
        commands: [
          { id: 'settings', title: 'Clashing settings' },
          { id: 'mine', title: 'Mine' }
        ]
      }
    })
    fs.mkdirSync(path.join(data, 'extensions', 'broken'))
    fs.writeFileSync(path.join(data, 'extensions', 'broken', 'skribly-plugin.json'), '{ not json')
    fs.writeFileSync(path.join(data, 'extensions', 'stray.txt'), 'x')
    fs.writeFileSync(
      path.join(data, 'extensions', 'plugin-grants.json'),
      JSON.stringify({
        fine: { enabled: true, granted: [], digest: digestPlugin(fine), changedAt: '2026-12-01T00:00:00.000Z' }
      })
    )
  })
})

test.afterAll(async () => {
  await launched.close()
})

test('an update keeps good plugins on, switches off old ones with a repair button and hides clashes', async () => {
  const { page } = launched
  await openView(page, 'extend')
  const grants = JSON.parse(fs.readFileSync(path.join(dir, 'extensions', 'plugin-grants.json'), 'utf8'))
  expect(grants.version).toBe(1)
  expect(Object.keys(grants.plugins)).toEqual(['fine'])
  expect(fs.existsSync(path.join(dir, 'extensions', 'plugin-grants.json.v0.bak'))).toBe(true)

  const list = page.getByRole('navigation', { name: 'Plugins' })
  await expect(list.getByRole('button', { name: /fine/ })).toContainText('Enabled')
  await expect(list.getByRole('button', { name: /old-api/ })).toContainText('Needs an update')
  await expect(list.getByRole('button', { name: /broken/ })).toContainText('Has errors')

  await list.getByRole('button', { name: /skribly/ }).click()
  const review = page.locator('article.ext-review')
  await expect(review).toContainText('skribly.settings')
  await expect(review.getByRole('button', { name: 'Clashing settings' })).toHaveCount(0)

  await list.getByRole('button', { name: /old-api/ }).click()
  await expect(review).toContainText('built for an older Agent')
  const result = await new AxeBuilder({ page }).withTags(TAGS).setLegacyMode().analyze()
  const report = result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  expect(report, report.join('\n')).toEqual([])

  await review.getByRole('button', { name: 'Update for this version' }).click()
  const form = page.locator('section.ext-wish')
  await expect(form.getByRole('heading', { name: 'Change this extension' })).toBeVisible()
  await expect(form.getByLabel('Plugin name')).toHaveValue('old-api')
  await expect(form.getByLabel('Describe what to change')).toHaveValue(
    /built for an older Agent[\s\S]*Plugin API changes/
  )
  const panes = (await page.evaluate(() =>
    (window as unknown as { skribly: { invoke: (m: string) => Promise<unknown> } }).skribly.invoke('termList')
  )) as unknown[]
  expect(panes).toEqual([])
  await form.getByRole('button', { name: 'Cancel' }).click()
})
