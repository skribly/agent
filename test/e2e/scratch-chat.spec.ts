/*
 * End-to-end check of a scratch chat in the agent panel of the built app. A saved scratch chat (no project) and one
 * project are seeded, so no agent needs to be installed. The scratch chat is offered in the panel while the project is
 * open, is listed in the panel's history menu with its "without a project" mark, and attaching it to the project
 * removes the scratch row and keeps the chat in the project. axe finds nothing in the panel.
 * Run: npm run build, then npm run test:e2e -- scratch-chat
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''
let scratch = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-scratch-project-'))
  scratch = path.join(dir, 'scratch', '20261206-090000-e2e')
  fs.mkdirSync(scratch, { recursive: true })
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
        id: 'chat-scratch',
        agent: 'claude',
        cwd: scratch,
        title: 'Szkic 1',
        allowEdits: true,
        busy: false,
        messages: [
          { role: 'user', text: 'Sketch a CSV parser' },
          { role: 'agent', text: 'Here is a first idea.' }
        ],
        dock: true,
        scratch: true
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

test('a scratch chat stays in the panel next to the project and can be attached to it', async () => {
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  const dock = page.locator('.dock')
  await expect(dock.getByText('Here is a first idea.')).toBeVisible()
  await expect(dock.getByText('Chat without a project.')).toBeVisible()

  await dock.getByRole('button', { name: 'Conversations in this project' }).click()
  const row = page.locator('.tb-item').filter({ hasText: 'Szkic 1' })
  await expect(row).toContainText('without a project')
  await page.keyboard.press('Escape')

  const results = await new AxeBuilder({ page })
    .include('.dock')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  expect(results.violations.map((v) => v.id)).toEqual([])

  await dock.getByRole('button', { name: /Attach to a project/ }).click()
  await page.getByRole('option', { name: 'demo' }).click()
  await expect(dock.getByText('Chat without a project.')).toBeHidden()
  await expect(dock.getByText('Here is a first idea.')).toBeVisible()
})
