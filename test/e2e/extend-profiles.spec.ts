/*
 * Extension profiles in the built app (.docs/adr/0005-extension-runtime-and-review.md, "Profiles"). The first app
 * starts on a data folder with two plugins made by hand; the person opens Profiles in "Extend the Agent", saves both
 * plugins as a profile (the description stands in for the missing wish and is edited; the plugins come in the
 * name order of the plugin discovery, so todo-scan before word-count), and exports the profile to
 * one file through the save dialog (stubbed to a path of the test). A second app starts on a fresh data folder:
 * importing the file through the open dialog (stubbed the same way) shows what the file holds before anything is
 * written, then adds the profile with both plugins marked as missing on this computer and nothing enabled or granted.
 * "Build again" opens the wish form with the plugin's name and its kept prompt and starts nothing by itself. The
 * profiles card passes axe.
 * Run: npm run build, then SKRIBLY_E2E_QUIET=1 npm run test:e2e -- extend-profiles
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openView } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

let file = ''

function plant(base: string, name: string, description: string): void {
  const folder = path.join(base, 'extensions', name)
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(
    path.join(folder, 'skribly-plugin.json'),
    JSON.stringify({
      name,
      displayName: name,
      version: '1.0.0',
      description,
      apiVersion: '^1.0',
      main: 'index.mjs',
      permissions: [],
      contributes: { commands: [{ id: 'run', title: 'Run' }] }
    })
  )
  fs.writeFileSync(path.join(folder, 'index.mjs'), 'export default { activate() { return { commands: {} } } }\n')
}

test.beforeAll(() => {
  file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-profiles-')), 'profiles.json')
})

test.afterAll(() => {
  fs.rmSync(path.dirname(file), { recursive: true, force: true })
})

test('saves and exports a profile of the plugins found', async () => {
  const launched = await launchApp((data) => {
    plant(data, 'word-count', 'Counts the words of the open file.')
    plant(data, 'todo-scan', 'Lists the TODO lines of the project.')
  })
  try {
    const { app, page } = launched
    await openView(page, 'extend')
    await page.getByRole('button', { name: 'Profiles', exact: true }).click()
    const card = page.locator('section.ext-profiles')
    await expect(card.getByRole('heading', { name: 'Extension profiles' })).toBeVisible()
    await card.getByRole('button', { name: 'Save plugins as a profile' }).click()

    const dialog = page.getByRole('dialog', { name: 'Save plugins as a profile' })
    await dialog.getByLabel('Profile name').fill('Local helpers')
    const prompt = dialog.getByLabel('Prompt for a rebuild: word-count')
    await expect(prompt).toHaveValue('Counts the words of the open file.')
    await prompt.fill('Count the words of the open Markdown file and show them in the status bar.')
    await dialog.getByRole('button', { name: 'Save profile' }).click()
    await expect(dialog).toHaveCount(0)

    const profile = card.locator('[data-profile="local-helpers"]')
    await expect(profile).toContainText('todo-scan, word-count')
    await expect(profile).toContainText('Every plugin of this profile is in place.')

    await app.evaluate(({ dialog: native }, target) => {
      native.showSaveDialog = (async () => ({ canceled: false, filePath: target })) as typeof native.showSaveDialog
    }, file)
    await card.getByRole('button', { name: 'Export profiles' }).click()
    await expect.poll(() => fs.existsSync(file)).toBe(true)
    const bundle = JSON.parse(fs.readFileSync(file, 'utf8'))
    expect(bundle.format).toBe('skribly-extension-profiles')
    expect(bundle.profiles[0].plugins.map((p: { name: string }) => p.name)).toEqual(['todo-scan', 'word-count'])
    expect(bundle.profiles[0].plugins[1].prompt).toBe(
      'Count the words of the open Markdown file and show them in the status bar.'
    )
    expect(JSON.stringify(bundle)).not.toMatch(/enabled|granted/)
  } finally {
    await launched.close()
  }
})

test('imports the profile into a fresh data folder and offers the rebuild', async () => {
  let dir = ''
  const launched = await launchApp((data) => {
    dir = data
  })
  try {
    const { app, page } = launched
    await openView(page, 'extend')
    await page.getByRole('button', { name: 'Profiles', exact: true }).click()
    const card = page.locator('section.ext-profiles')
    await expect(card).toContainText('No profiles yet.')

    await app.evaluate(({ dialog: native }, source) => {
      native.showOpenDialog = (async () => ({ canceled: false, filePaths: [source] })) as typeof native.showOpenDialog
    }, file)
    await card.getByRole('button', { name: 'Import profiles' }).click()
    const dialog = page.getByRole('dialog', { name: 'Import extension profiles' })
    await expect(dialog).toContainText('Local helpers')
    expect(fs.existsSync(path.join(dir, 'extensions', 'profiles.json'))).toBe(false)
    await dialog.getByRole('button', { name: /Import/ }).click()
    await expect(dialog).toHaveCount(0)

    const profile = card.locator('[data-profile="local-helpers"]')
    await expect(profile.getByText('Not on this computer')).toHaveCount(2)
    expect(fs.readdirSync(path.join(dir, 'extensions')).toSorted()).toEqual(['profiles.json'])

    const result = await new AxeBuilder({ page })
      .include('section.ext-profiles')
      .withTags(TAGS)
      .setLegacyMode()
      .analyze()
    const report = result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
    expect(report, report.join('\n')).toEqual([])

    await profile.getByRole('button', { name: 'Build again: word-count' }).click()
    const form = page.locator('section.ext-wish')
    await expect(form.getByRole('heading', { name: 'New extension' })).toBeVisible()
    await expect(form.getByLabel('Plugin name')).toHaveValue('word-count')
    await expect(form.getByLabel('Describe what you need')).toHaveValue(
      'Count the words of the open Markdown file and show them in the status bar.'
    )
    const panes = (await page.evaluate(() =>
      (window as unknown as { skribly: { invoke: (m: string) => Promise<unknown> } }).skribly.invoke('termList')
    )) as unknown[]
    expect(panes).toEqual([])
    await form.getByRole('button', { name: 'Cancel' }).click()
  } finally {
    await launched.close()
  }
})
