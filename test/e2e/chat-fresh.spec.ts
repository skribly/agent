/*
 * End-to-end check of the new agent context button in the agent panel of the built app, on a seeded project with a
 * saved chat that has one finished turn, so no agent needs to be installed. The button adds a divider below the old
 * turns, keeps them on screen and then turns itself off until something new is said; a chat without messages
 * cannot start a new context.
 * Run: npm run build, then npm run test:e2e -- chat-fresh
 */

import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { composerAction, composerMenu, launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-fresh-'))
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
        id: 'chat-fresh',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Stop times',
        allowEdits: true,
        busy: false,
        sessionId: 'old-session',
        messages: [
          { role: 'user', text: 'Fix the stop times' },
          { role: 'agent', text: 'Fixed the rounding in the list.' }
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

const dock = (page: Page) => page.locator('.dock')

test('a new context keeps the thread above a divider and cannot be repeated', async () => {
  const { page } = launched
  if (!(await dock(page).isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await dock(page).locator('textarea').waitFor({ state: 'visible' })
  await composerAction(page, 'New context')
  await expect(dock(page).locator('.chat-fresh')).toHaveCount(1)
  await expect(dock(page).locator('.chat-fresh')).toContainText('New agent context')
  await expect(dock(page).getByText('Fixed the rounding in the list.')).toBeVisible()
  const item = (await composerMenu(page)).getByRole('menuitem', { name: 'New context', exact: true })
  await expect(item).toBeDisabled()
  await page.keyboard.press('Escape')
})
