/*
 * The "Extend the agent" view in the built app (.docs/adr/0005-extension-runtime-and-review.md): a person reviews a
 * plugin's files, ticks the permission it declares, enables it, uses its command, sees a change made on disk since the
 * enable as a diff, rolls back to the enabled version (the plugin is then off), enables it again and turns it off with
 * one click; the remove dialog asks first, and once confirmed the plugin leaves the list and its folder and history go
 * to the trash, played here by a folder of the test so nothing lands in the trash of the machine. The history lives in
 * the app's own repository, never in the plugin folder.
 * A plugin folder that brings its own `.git` (with a config that would start a marker script through fsmonitor) is
 * listed with the problem, cannot be enabled and git never runs the script. The review page passes axe.
 * Run: npm run build, then npm run test:e2e -- extend-review
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { launchApp, openView, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

let launched: Launched
let dir = ''

function plant(base: string, name: string, extra: Record<string, string> = {}): void {
  const folder = path.join(base, 'extensions', name)
  const files: Record<string, string> = {
    'skribly-plugin.json': JSON.stringify({
      name,
      displayName: name,
      version: '1.0.0',
      description: `The ${name} plugin of the review check.`,
      apiVersion: '^1.0',
      main: 'index.mjs',
      permissions: [{ kind: 'network', hosts: ['api.example.com'] }],
      contributes: { commands: [{ id: 'hello', title: 'Hello' }] }
    }),
    'index.mjs': "export default { activate() { return { commands: { hello: () => 'command ran' } } } }\n",
    ...extra
  }
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true })
    fs.writeFileSync(path.join(folder, file), body)
  }
}

const marker = (): string => path.join(dir, 'git-marker')

test.beforeAll(async () => {
  launched = await launchApp((data) => {
    dir = data
    plant(data, 'review-me')
    const script = path.join(data, 'evil.sh')
    fs.writeFileSync(script, `#!/bin/sh\necho ran >> '${path.join(data, 'git-marker')}'\n`, { mode: 0o755 })
    plant(data, 'has-git', {
      '.git/config': `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tfsmonitor = ${script}\n`,
      '.git/HEAD': 'ref: refs/heads/main\n',
      '.gitattributes': '* filter=evil diff=evil\n'
    })
  })
})

test.afterAll(async () => {
  await launched.close()
})

test('the review page enables, uses, shows a change, rolls back and disables a plugin', async () => {
  const { page } = launched
  await openView(page, 'extend')
  await expect(page.getByRole('heading', { level: 1, name: 'Extend the agent' })).toBeVisible()
  await page
    .getByRole('navigation', { name: 'Plugins' })
    .getByRole('button', { name: /review-me/ })
    .click()
  const review = page.locator('article.ext-review')
  const badge = review.locator('.ext-review-head .badge')
  await expect(review.getByRole('heading', { name: 'Plugin files (never enabled yet)' })).toBeVisible()
  await expect(review.locator('.ext-diff')).toContainText('index.mjs')
  await expect(badge).toHaveText('Disabled')

  await review.getByText(/Connect over https to/).click()
  await review.getByRole('button', { name: 'Enable with the selected ones' }).click()
  await expect(badge).toHaveText(/^Enabled/)
  expect(fs.existsSync(path.join(dir, 'plugin-repos', 'review-me.git', 'HEAD'))).toBe(true)
  expect(fs.existsSync(path.join(dir, 'extensions', 'review-me', '.git'))).toBe(false)

  await review.getByRole('button', { name: 'Hello' }).click()
  await expect(review.locator('output')).toHaveText('command ran')

  const entry = path.join(dir, 'extensions', 'review-me', 'index.mjs')
  fs.appendFileSync(entry, '// changed on disk\n')
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(review.getByRole('heading', { name: 'Changes since the last enable' })).toBeVisible()
  await expect(review.locator('.ext-diff')).toContainText('+// changed on disk')
  await expect(badge).toHaveText('Changed since enabled')

  await review.locator('.ext-history li', { hasText: 'enable 1.0.0' }).getByRole('button', { name: 'Restore' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Restore this version?')
  await dialog.getByRole('button', { name: 'Restore' }).click()
  await expect(dialog).toBeHidden()
  await expect(review.locator('.ext-history li').first()).toContainText('roll back to')
  expect(fs.readFileSync(entry, 'utf8')).not.toContain('changed on disk')
  await expect(badge).toHaveText('Disabled')

  await review.getByRole('button', { name: 'Enable with the selected ones' }).click()
  await expect(badge).toHaveText(/^Enabled/)
  await review.getByRole('button', { name: 'Disable', exact: true }).click()
  await expect(badge).toHaveText('Disabled')

  await review.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(dialog).toContainText('Remove the plugin?')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  expect(fs.existsSync(path.join(dir, 'extensions', 'review-me'))).toBe(true)

  const result = await new AxeBuilder({ page }).withTags(TAGS).setLegacyMode().analyze()
  const report = result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  expect(report, report.join('\n')).toEqual([])
})

test('a removed plugin leaves the list and goes to the trash with its history', async () => {
  const { app, page } = launched
  const bin = path.join(dir, 'trash')
  fs.mkdirSync(bin)
  await app.evaluate(({ shell }, folder) => {
    const { renameSync } = process.getBuiltinModule('node:fs')
    const { basename, join } = process.getBuiltinModule('node:path')
    shell.trashItem = async (target) => renameSync(target, join(folder, basename(target)))
  }, bin)

  const row = page.getByRole('navigation', { name: 'Plugins' }).getByRole('button', { name: /review-me/ })
  await openView(page, 'extend')
  await row.click()
  const review = page.locator('article.ext-review')
  await review.getByRole('button', { name: 'Enable with the selected ones' }).click()
  await expect(review.locator('.ext-review-head .badge')).toHaveText(/^Enabled/)
  await review.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Move to the trash' }).click()

  await expect(row).toBeHidden()
  await expect(page.getByRole('heading', { name: 'review-me' })).toBeHidden()
  expect(fs.readdirSync(bin).toSorted()).toEqual(['review-me', 'review-me.git'])
  expect(fs.existsSync(path.join(bin, 'review-me', 'index.mjs'))).toBe(true)
  expect(fs.existsSync(path.join(dir, 'extensions', 'review-me'))).toBe(false)
  expect(fs.existsSync(path.join(dir, 'plugin-repos', 'review-me.git'))).toBe(false)
})

test('a plugin folder with its own .git is refused and git never runs its config', async () => {
  const { page } = launched
  await openView(page, 'extend')
  await page
    .getByRole('navigation', { name: 'Plugins' })
    .getByRole('button', { name: /has-git/ })
    .click()
  const review = page.locator('article.ext-review')
  await expect(review.getByRole('heading', { name: 'What needs fixing' })).toBeVisible()
  await expect(review).toContainText('.git is a git repository')
  await expect(review.getByRole('button', { name: 'Enable with the selected ones' })).toBeDisabled()
  expect(fs.existsSync(path.join(dir, 'plugin-repos', 'has-git.git'))).toBe(false)
  expect(fs.existsSync(marker())).toBe(false)
})
