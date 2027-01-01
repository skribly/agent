/*
 * End-to-end check of editing a message that waits in the queue of a chat, in the agent panel of the built app with a
 * stand-in agent (fake-agent.ts), so no agent needs to be installed. The pencil puts the message and its file into the
 * composer and keeps it out of the queue; sending returns it to its place and brings back the draft that was there;
 * cancelling returns it unchanged. An edited message is not sent when the answer ends, and is sent at once after that.
 * Run: npm run build, then npm run test:e2e -- chat-queue-edit
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fakeAgent, type FakeAgent } from './fake-agent'
import { launchApp, type Launched } from './helpers'

test.skip(process.platform === 'win32', 'the stand-in agent is a shell script')

let launched: Launched
let agent: FakeAgent
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-queue-'))
  fs.writeFileSync(path.join(project, 'notes.txt'), 'hello\n')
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
        id: 'chat-queue',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Queue',
        allowEdits: true,
        busy: false,
        messages: [],
        dock: true
      }
    ])
  )
}

test.beforeAll(async () => {
  agent = fakeAgent()
  launched = await launchApp(seed, agent.env)
  await agent.ready(launched.page)
})

test.afterAll(async () => {
  await launched.close()
  agent.remove()
  fs.rmSync(project, { recursive: true, force: true })
})

const composer = (page: Page) => page.locator('.dock .composer-field > textarea')
const queued = (page: Page) => page.locator('.dock .bubble.queued')
const chips = (page: Page) => page.locator('.dock .file-chips .badge')
const bar = (page: Page) => page.locator('.dock').getByText('You are editing a queued message.')
const send = async (page: Page, text: string) => {
  await composer(page).fill(text)
  await composer(page).press('Enter')
}

test('a queued message is edited in the composer and returns to its place', async () => {
  const { app, page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await composer(page).waitFor({ state: 'visible' })
  await send(page, 'start')
  await expect.poll(() => agent.prompts().length).toBe(1)

  await app.evaluate(
    ({ dialog }, picked) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
    },
    path.join(project, 'notes.txt')
  )
  await page.locator('.dock .composer-box').getByRole('button', { name: 'Attach' }).click()
  await page.getByRole('button', { name: 'Files', exact: true }).click()
  await expect(chips(page)).toHaveCount(1)
  await send(page, 'one')
  await expect(queued(page)).toHaveCount(1)
  await send(page, 'two')
  await send(page, 'three')
  await expect(queued(page)).toHaveCount(3)
  await expect(chips(page)).toHaveCount(0)

  await composer(page).fill('my draft')
  await queued(page).first().getByRole('button', { name: 'Edit the message' }).click()
  await expect(composer(page)).toHaveValue('one')
  await expect(composer(page)).toBeFocused()
  await expect(chips(page)).toContainText('notes.txt')
  await expect(queued(page)).toHaveCount(2)
  await expect(bar(page)).toBeVisible()
  await expect(queued(page).first().getByRole('button', { name: 'Edit the message' })).toBeDisabled()
  const results = await new AxeBuilder({ page })
    .include('.dock')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  expect(results.violations.map((v) => v.id)).toEqual([])

  await send(page, 'one, changed')
  await expect(queued(page)).toHaveCount(3)
  await expect(queued(page).nth(0)).toContainText('one, changed')
  await expect(queued(page).nth(0)).toContainText('notes.txt')
  await expect(queued(page).nth(1)).toContainText('two')
  await expect(bar(page)).toBeHidden()
  await expect(composer(page)).toHaveValue('my draft')
  await expect(chips(page)).toHaveCount(0)
})

test('cancelling an edit puts the message back unchanged', async () => {
  const { page } = launched
  await queued(page).nth(1).getByRole('button', { name: 'Edit the message' }).click()
  await composer(page).fill('two, half written')
  await page.locator('.dock').getByRole('button', { name: 'Cancel the edit' }).click()
  await expect(queued(page)).toHaveCount(3)
  await expect(queued(page).nth(1)).toContainText('two')
  await expect(queued(page).nth(1)).not.toContainText('half written')
  await expect(composer(page)).toHaveValue('my draft')
  await expect(composer(page)).toBeFocused()
})

test('a message being edited stays out of the queue when the answer ends', async () => {
  const { page } = launched
  await composer(page).fill('')
  await queued(page).first().getByRole('button', { name: 'Edit the message' }).click()
  agent.finish('done')
  await expect.poll(() => agent.prompts().length).toBe(2)
  expect(agent.prompts()[1]).toContain('two')
  await expect(composer(page)).toHaveValue('one, changed')
  agent.finish('done')
  await expect.poll(() => agent.prompts().length).toBe(3)
  expect(agent.prompts()[2]).toContain('three')
  agent.finish('done')
  await expect(page.locator('.dock').getByText('The answer has ended')).toBeVisible()
  expect(agent.prompts()).toHaveLength(3)
  await composer(page).press('Enter')
  await expect.poll(() => agent.prompts().length).toBe(4)
  expect(agent.prompts()[3]).toContain('one, changed')
  expect(agent.prompts()[3]).toContain(path.join(project, 'notes.txt'))
  await expect(queued(page)).toHaveCount(0)
  await expect(bar(page)).toBeHidden()
  agent.finish('done')
})
