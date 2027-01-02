/*
 * End-to-end check of the next-message suggestion in the agent panel of the built app, on a seeded project with a
 * saved chat that has one finished turn, so no agent needs to be installed. The lightbulb is enabled on an empty
 * composer after an answer, is disabled while there is a draft, and pressing it without an installed headless agent
 * shows no suggestion and sends nothing: the thread keeps its two messages.
 * Run: npm run build, then npm run test:e2e -- next-prompt
 */

import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { composerMenu, launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-next-'))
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
        id: 'chat-next',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Stop times',
        allowEdits: true,
        busy: false,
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

const composer = (page: Page) => page.locator('.dock textarea')

test('the lightbulb follows the draft and never sends anything by itself', async () => {
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await composer(page).waitFor({ state: 'visible' })
  const bulb = async () => (await composerMenu(page)).getByRole('menuitem', { name: 'Suggest the next message' })
  const close = () => page.keyboard.press('Escape')
  await composer(page).fill('')
  await expect(await bulb()).toBeEnabled()
  await close()
  await composer(page).fill('A draft')
  await expect(await bulb()).toBeDisabled()
  await close()
  await composer(page).fill('')
  await (await bulb()).click()
  await expect(page.locator('.dock .chat-idea')).toHaveCount(0)
  await expect(page.locator('.dock').getByText('Fixed the rounding in the list.')).toBeVisible()
  await expect(page.locator('.dock')).toContainText('Fix the stop times')
  await expect(composer(page)).toHaveValue('')
})
