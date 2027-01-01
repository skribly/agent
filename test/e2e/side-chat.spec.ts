/*
 * End-to-end check of the side chat in the agent panel of the built app, on a seeded project with a saved chat that
 * has a few turns, so no agent needs to be installed. The Side chat item of the composer's More menu opens a second chat in the panel that
 * starts with only its note, in the interface language (the main turns stay out of it), has no such item of its own, is listed in the
 * panel's conversation menu next to the main chat, and the main chat is unchanged when picked again. axe finds
 * nothing in the panel. The text of an answer in the panel can be selected with the mouse.
 * Run: npm run build, then npm run test:e2e -- side-chat
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { composerAction, composerMenu, launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-side-'))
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
        allowEdits: true,
        busy: false,
        messages: [
          { role: 'user', text: 'Fix the stop times' },
          { role: 'agent', text: 'The rounding happens twice in the list.' }
        ],
        dock: true
      }
    ])
  )
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('the side chat opens beside the main chat and keeps the main thread out of it', async () => {
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  const dock = page.locator('.dock')
  await expect(dock.getByText('The rounding happens twice in the list.')).toBeVisible()

  await composerAction(page, 'Side chat')
  await expect(dock.locator('.tool-line')).toHaveCount(1)
  await expect(dock.locator('.tool-line')).toContainText('Side chat on “Stop times”')
  await expect(dock.getByText('The rounding happens twice in the list.')).toBeHidden()
  await expect((await composerMenu(page)).getByRole('menuitem', { name: 'Side chat' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)

  const results = await new AxeBuilder({ page })
    .include('.dock')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  expect(results.violations.map((v) => v.id)).toEqual([])

  await dock.getByRole('button', { name: 'Conversations in this project' }).click()
  await expect(page.locator('.tb-item')).toHaveCount(2)
  await page
    .locator('.tb-item')
    .filter({ hasText: /^Stop times$/ })
    .locator('.tb-row')
    .click()
  await expect(dock.getByText('The rounding happens twice in the list.')).toBeVisible()
  await expect((await composerMenu(page)).getByRole('menuitem', { name: 'Side chat' })).toBeEnabled()
  await page.keyboard.press('Escape')
})

test('the text of a chat in the agent panel can be selected with the mouse', async () => {
  const { page } = launched
  const answer = page.locator('.dock .bubble.agent', { hasText: 'The rounding happens twice in the list.' })
  const box = await answer.evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node.firstChild ?? node)
    const { left, right, top, bottom } = range.getBoundingClientRect()
    return { left, right, top, bottom }
  })
  await page.mouse.move(box.left + 1, box.top + 4)
  await page.mouse.down()
  await page.mouse.move(box.right + 2, box.bottom - 4, { steps: 8 })
  await page.mouse.up()
  expect(await page.evaluate(() => window.getSelection()?.toString().trim())).toBe(
    'The rounding happens twice in the list.'
  )
})
