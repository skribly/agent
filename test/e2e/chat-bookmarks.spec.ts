/*
 * End-to-end check of bookmarks on answers, in the agent panel of the built app on a seeded long chat, so no agent needs
 * to be installed. An early answer is bookmarked, the app is started again on the saved chats, and the list in the
 * header of the chat moves the conversation, and nothing else in the window, back to that answer.
 * Run: npm run build, then npm run test:e2e -- chat-bookmarks
 */

import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, type Launched } from './helpers'

const CHATS = 'chats.json'
let launched: Launched
let project = ''
let data = ''

const seed = (dir: string): void => {
  data = dir
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  const messages = Array.from({ length: 20 }, (_, i) => [
    { role: 'user', text: `Question ${i + 1}` },
    { role: 'agent', text: `Answer number ${i + 1}.\n\n${'A line of the answer.\n\n'.repeat(4)}` }
  ]).flat()
  const chat = {
    id: 'chat-long',
    agent: 'claude',
    cwd: project,
    projectId: 'p1',
    title: 'Long talk',
    allowEdits: true,
    busy: false,
    messages,
    dock: true
  }
  fs.writeFileSync(path.join(dir, CHATS), JSON.stringify([chat]))
}

const openDock = async (page: Page) => {
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await expect(page.locator('.dock .chat')).toBeVisible()
}
const answer = (page: Page, number: number) =>
  page.locator('.dock .bubble.agent').filter({ hasText: `Answer number ${number}.` })
const list = (page: Page) => page.locator('.dock').getByRole('button', { name: /^Bookmarks in the conversation/ })
const saved = () => fs.readFileSync(path.join(data, CHATS), 'utf8')

test.beforeAll(async () => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-bookmarks-'))
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('a bookmarked answer is found again after a restart', async () => {
  await openDock(launched.page)
  await expect(list(launched.page)).toHaveCount(0)
  const mark = answer(launched.page, 3).getByRole('button', { name: 'Bookmark' })
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await expect(list(launched.page)).toHaveText('1')
  await expect.poll(saved).toMatch(/"bookmark": *true/)

  const chats = saved()
  await launched.close()
  launched = await launchApp((dir) => {
    seed(dir)
    fs.writeFileSync(path.join(dir, CHATS), chats)
  })
  const { page } = launched
  await openDock(page)
  await expect(answer(page, 20)).toBeInViewport()
  await expect(answer(page, 3)).not.toBeInViewport()
  const header = await list(page).boundingBox()

  await list(page).click()
  await page.locator('.tb-popover').getByRole('button', { name: 'Answer number 3.' }).click()
  await expect(answer(page, 3)).toBeInViewport()
  await expect(answer(page, 20)).not.toBeInViewport()
  expect(await list(page).boundingBox()).toEqual(header)

  await answer(page, 3).getByRole('button', { name: 'Bookmark' }).click()
  await expect(list(page)).toHaveCount(0)
})
