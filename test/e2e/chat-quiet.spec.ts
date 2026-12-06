/*
 * End-to-end check of the quiet switch and the tool log in the agent panel of the built app, on a seeded project with
 * a saved chat that has two runs of tool lines, an error and an answer, so no agent needs to be installed. Hiding the
 * agent's work folds each run of tool lines into one counted row and keeps the error and the conversation; the tool
 * log lists every tool call with the turn it answered; the switch is remembered after a reload.
 * Run: npm run build, then npm run test:e2e -- chat-quiet
 */

import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-quiet-'))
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
        id: 'chat-quiet',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Cart totals',
        allowEdits: true,
        busy: false,
        messages: [
          { role: 'user', text: 'Fix the cart totals' },
          { role: 'tool', text: 'Read src/cart.ts' },
          { role: 'tool', text: 'Grep total' },
          { role: 'error', text: 'Test run failed once' },
          { role: 'tool', text: 'Edit src/cart.ts' },
          { role: 'agent', text: 'Fixed the rounding in the cart.' }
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

const openDock = async (page: Page): Promise<void> => {
  if (!(await dock(page).isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await dock(page).locator('textarea').waitFor({ state: 'visible' })
}

test('hiding the agent work folds tool runs and keeps errors and the conversation', async () => {
  const { page } = launched
  await openDock(page)
  await expect(dock(page).getByText('Read src/cart.ts')).toBeVisible()
  await dock(page).getByRole('button', { name: "Hide the agent's work" }).click()
  await expect(dock(page).getByText('Read src/cart.ts')).toHaveCount(0)
  await expect(dock(page).getByText('2 hidden tool steps')).toBeVisible()
  await expect(dock(page).getByText('1 hidden tool step', { exact: false })).toBeVisible()
  await expect(dock(page).getByText('Test run failed once')).toBeVisible()
  await expect(dock(page).getByText('Fixed the rounding in the cart.')).toBeVisible()
  await expect(dock(page)).toContainText('Fix the cart totals')
})

test('the tool log lists every tool call with its turn', async () => {
  const { page } = launched
  await openDock(page)
  await dock(page).getByRole('button', { name: 'Tool log', exact: true }).click()
  const log = dock(page).getByRole('list', { name: 'Tool log' })
  await expect(log.getByRole('listitem')).toHaveCount(3)
  await expect(log).toContainText('Edit src/cart.ts')
  await dock(page).getByRole('button', { name: 'Close the tool log' }).click()
  await expect(log).toHaveCount(0)
})

test('the quiet switch is remembered after a reload', async () => {
  const { page } = launched
  await page.reload()
  await openDock(page)
  await expect(dock(page).getByRole('button', { name: "Show the agent's work" })).toBeVisible()
  await dock(page).getByRole('button', { name: "Show the agent's work" }).click()
  await expect(dock(page).getByText('Grep total')).toBeVisible()
})
