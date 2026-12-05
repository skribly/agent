/*
 * End-to-end check of the person's choices in Settings (npm run build, then npm run test:e2e -- configurable).
 * One setting of each kind is found with the Settings search, changed, checked for its effect, exported with the
 * settings section of an archive and reset: a choice of two (density, which sets data-density on the root), a list
 * (accent, data-accent), a switch (labels under the rail icons), a number (panels per tab) and a text (the palette
 * shortcut, which then opens the palette). The save dialog of the export is replaced in the main process by a fixed
 * file in the temporary data folder, and the archive is read with the app's own zip reader. The search announces only
 * the number of matches, and a setting whose switch lives in the Themes view opens there with the switch focused.
 */

import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readZip } from '../../src/main/services/transfer/zip'
import { clickSwitch, launchApp, openView, type Launched } from './helpers'

const stored = (page: Page): Promise<Record<string, unknown>> =>
  page.evaluate(
    async () =>
      (await (window as unknown as { skribly: { invoke: (m: string) => Promise<unknown> } }).skribly.invoke(
        'settingsGet'
      )) as Record<string, unknown>
  )

const row = (page: Page, key: string) => page.locator(`[id="setting-${key}"]`)

async function find(page: Page, query: string, key: string): Promise<void> {
  const search = page.getByRole('searchbox', { name: 'Search settings' })
  await search.fill(query)
  await page.locator(`[data-setting="${key}"]`).click()
  await row(page, key).waitFor({ state: 'visible' })
}

const KINDS = ['density', 'accent', 'sidebar.labels', 'panels.perTab', 'shortcuts.palette']

let run: Launched
let archive: string

test.beforeAll(async () => {
  run = await launchApp()
  archive = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-e2e-export-')), 'export.zip')
  await openView(run.page, 'settings')
})

test.afterAll(async () => {
  await run?.close()
  fs.rmSync(path.dirname(archive), { recursive: true, force: true })
})

test('changes one setting of each kind and sees its effect', async () => {
  const { page } = run
  await find(page, 'density', 'density')
  await row(page, 'density').getByRole('radio', { name: 'Comfortable' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-density', 'comfortable')

  await find(page, 'accent', 'accent')
  await row(page, 'accent')
    .getByRole('button', { name: /Accent colour/ })
    .click()
  await page.getByRole('option', { name: 'Teal' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'teal')

  await find(page, 'labels', 'sidebar.labels')
  await clickSwitch(row(page, 'sidebar.labels').getByRole('switch'))

  await find(page, 'panels in one tab', 'panels.perTab')
  await row(page, 'panels.perTab').getByRole('button', { name: 'More panels' }).click()

  await find(page, 'command palette', 'shortcuts.palette')
  const field = row(page, 'shortcuts.palette').getByRole('textbox')
  await field.fill('mod+j')
  await field.press('Enter')

  await expect.poll(async () => (await stored(page)).shortcuts).toMatchObject({ palette: 'mod+j' })
  const saved = await stored(page)
  expect(saved.sidebar).toMatchObject({ labels: false })
  expect(saved.panels).toMatchObject({ perTab: 4 })

  await page.locator('#main-content').focus()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+j' : 'Control+j')
  await expect(page.locator('.palette')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.palette')).toBeHidden()
})

test('exports the changed settings with the archive', async () => {
  const { app, page } = run
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as typeof dialog.showSaveDialog
  }, archive)
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('')
  await page.locator('button[aria-labelledby^="sec-transfer-label"]').click()
  await page.getByRole('button', { name: 'Export…' }).click()
  await expect.poll(() => fs.existsSync(archive)).toBe(true)
  const settings = JSON.parse(readZip(fs.readFileSync(archive)).get('settings.json')?.toString('utf8') ?? '{}')
  expect(settings.density).toBe('comfortable')
  expect(settings.accent).toBe('teal')
  expect(settings.sidebar.labels).toBe(false)
  expect(settings.panels.perTab).toBe(4)
  expect(settings.shortcuts.palette).toBe('mod+j')
})

test('resets each of them to its default', async () => {
  const { page } = run
  const queries: Record<string, string> = {
    density: 'density',
    accent: 'accent',
    'sidebar.labels': 'labels',
    'panels.perTab': 'panels in one tab',
    'shortcuts.palette': 'command palette'
  }
  await KINDS.reduce(async (done, key) => {
    await done
    await find(page, queries[key], key)
    const reset = page.locator(`[data-reset="setting-${key}"]`)
    await reset.click()
    await expect(reset).toBeDisabled()
  }, Promise.resolve())
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact')
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'theme')
  const saved = await stored(page)
  expect(saved).toMatchObject({ density: 'compact', accent: 'theme' })
  expect(saved.sidebar).toMatchObject({ labels: true })
  expect(saved.panels).toMatchObject({ perTab: 3 })
  expect(saved.shortcuts).toMatchObject({ palette: 'mod+k' })
})

test('announces only the number of matches and opens a setting that lives in another view there', async () => {
  const { page } = run
  const search = page.getByRole('searchbox', { name: 'Search settings' })
  await search.fill('density')
  await expect(page.getByRole('status').filter({ hasText: /^1 setting$/ })).toHaveCount(1)
  await expect(page.locator('.settings-split [aria-live]')).toHaveCount(0)
  await search.fill('zzzz')
  await expect(page.getByRole('status').filter({ hasText: 'No such setting' })).toHaveCount(1)
  await search.fill('Open VSX')
  const result = page.locator('[data-setting="customThemes"]')
  await expect(result).toContainText('Appearance')
  await result.click()
  await row(page, 'customThemes').waitFor({ state: 'visible' })
  await expect(page.getByRole('switch', { name: 'Themes from editors and Open VSX' })).toBeFocused()
  await openView(page, 'settings')
})
