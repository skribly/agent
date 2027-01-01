/*
 * End-to-end check of the chat composer in the agent panel of the built app, on a seeded chat: under the field there is
 * one row of controls, every rarer action is in the More menu by its name, the goal is a field of one line that takes
 * the focus, steering is switched in the menu, and watching a pull request asks in the app's own dialog. axe finds
 * nothing in the panel and in the open menu.
 * Run: npm run build, then npm run test:e2e -- composer-more
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { composerAction, composerMenu, launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-more-'))
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([
      {
        id: 'chat-main',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Stop times',
        allowEdits: false,
        busy: false,
        messages: [{ role: 'user', text: 'Fix the stop times' }],
        dock: true
      }
    ])
  )
}

const axe = async (page: Page, place: string) => {
  const results = await new AxeBuilder({ page })
    .include(place)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  return results.violations.map((v) => v.id)
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('the controls under the field stand in one row', async () => {
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  const field = page.locator('.dock .composer-field')
  await expect(field).toBeVisible()
  const rows = await field
    .locator('.composer-send-row')
    .getByRole('button')
    .evaluateAll((buttons) => new Set(buttons.map((b) => Math.round(b.getBoundingClientRect().bottom / 12))).size)
  expect(rows).toBe(1)
  expect(await axe(page, '.dock')).toEqual([])
})

test('the menu names every rarer action and switches steering', async () => {
  const { page } = launched
  const menu = await composerMenu(page)
  const names = ['Commands', 'Saved prompts', 'Add a secret', 'Set a goal', 'Open in a terminal', 'Watch PR']
  await Promise.all(names.map((name) => expect(menu.getByRole('menuitem', { name, exact: true })).toBeVisible()))
  expect(await axe(page, '[role="menu"]')).toEqual([])
  const steer = menu.getByRole('menuitemcheckbox', { name: /Steer mid-turn/ })
  await expect(steer).toHaveAttribute('aria-checked', 'true')
  await steer.click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect((await composerMenu(page)).getByRole('menuitemcheckbox', { name: /Steer mid-turn/ })).toHaveAttribute(
    'aria-checked',
    'false'
  )
  await page.keyboard.press('Escape')
})

test('the goal is one line with the focus, and a pull request is asked for in a dialog', async () => {
  const { page } = launched
  await composerAction(page, 'Set a goal')
  const goal = page.locator('.dock').getByRole('textbox', { name: 'Goal for this session' })
  await expect(goal).toBeFocused()
  expect((await goal.boundingBox())?.height).toBeLessThan(40)
  await goal.fill('Stop times without a double rounding')
  await goal.press('Enter')
  await expect(page.locator('.dock')).toContainText('Stop times without a double rounding')

  await composerAction(page, 'Watch PR')
  const dialog = page.getByRole('dialog', { name: 'Watch a pull request' })
  await expect(dialog.getByRole('textbox')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Watch PR', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
})
