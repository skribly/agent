/*
 * End-to-end check of `@` mentions in the agent panel composer of the built app, on a seeded project with two saved
 * chats, so no agent needs to be installed. Typing `@` lists the other chat that has turns (never the chat itself), a
 * click turns it into a chip and drops the `@` from the draft, the chip's button removes it again, and axe finds
 * nothing in the panel while the list is open. When the agent lists models, a second `@model` chip replaces the first.
 * From the keyboard, the arrows move the highlight, Enter picks the highlighted entry and Escape closes the list
 * without sending.
 * Run: npm run build, then npm run test:e2e -- composer-mentions
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

const chat = (id: string, title: string, messages: { role: string; text: string }[]) => ({
  id,
  agent: 'claude',
  cwd: project,
  projectId: 'p1',
  title,
  allowEdits: true,
  busy: false,
  messages,
  dock: true
})

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-mentions-'))
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([
      chat('chat-login', 'Login fix', [
        { role: 'user', text: 'Why does login fail?' },
        { role: 'agent', text: 'The token expires too early.' }
      ]),
      chat('chat-now', 'Current work', [])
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

const composer = (page: Page) => page.locator('.dock textarea')

test('@ lists the other session, a pick becomes a chip and the chip can be removed', async () => {
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await composer(page).waitFor({ state: 'visible' })
  await composer(page).fill('Compare with @')
  const list = page.getByRole('listbox', { name: 'Mention' })
  await expect(list.getByRole('option', { name: '@Login fix' })).toBeVisible()
  await expect(list.getByRole('option', { name: '@Current work' })).toHaveCount(0)
  const models = list.getByRole('option', { name: /^@model:/ })

  const results = await new AxeBuilder({ page })
    .include('.dock')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  expect(results.violations.map((v) => v.id)).toEqual([])

  await list.getByRole('option', { name: '@Login fix' }).click()
  await expect(list).toBeHidden()
  await expect(composer(page)).toHaveValue('Compare with ')
  const chip = page.locator('.dock .chat-mention')
  await expect(chip).toHaveText(/@Login fix/)
  await chip.getByRole('button', { name: 'Remove mention' }).click()
  await expect(chip).toHaveCount(0)

  if ((await models.count()) < 2) return
  const [first, second] = [await models.nth(0).innerText(), await models.nth(1).innerText()]
  await composer(page).fill('Use @')
  await list.getByRole('option', { name: first }).click()
  await composer(page).fill('Use @')
  await list.getByRole('option', { name: second }).click()
  await expect(page.locator('.dock .chat-mention')).toHaveCount(1)
  await expect(page.locator('.dock .chat-mention')).toHaveText(second)
})

test('the keyboard picks a mention with Enter and closes the list with Escape', async () => {
  const { page } = launched
  await page.mouse.move(0, 0)
  await composer(page).fill('See @')
  const list = page.getByRole('listbox', { name: 'Mention' })
  const options = list.getByRole('option')
  await expect(options.first()).toHaveAttribute('aria-selected', 'true')
  if ((await options.count()) > 1) {
    await composer(page).press('ArrowDown')
    await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
    await composer(page).press('ArrowUp')
  }
  await expect(list.getByRole('option', { name: '@Login fix' })).toHaveAttribute('aria-selected', 'true')
  await composer(page).press('Enter')
  await expect(list).toBeHidden()
  await expect(composer(page)).toHaveValue('See ')
  const chip = page.locator('.dock .chat-mention')
  await expect(chip).toHaveText(/@Login fix/)
  await chip.getByRole('button', { name: 'Remove mention' }).click()

  await composer(page).fill('Again @')
  await expect(list).toBeVisible()
  await composer(page).press('Escape')
  await expect(list).toBeHidden()
  await expect(composer(page)).toHaveValue('Again ')
  await expect(chip).toHaveCount(0)
})
