/*
 * End-to-end check of bringing a result of a side chat into the main thread, on seeded chats, so no agent is needed.
 * The button on an answer puts it as a quote into the message field of the main chat and moves the focus there: in the
 * agent panel, and in the Agents view when the main chat is a pane. The text the person had there stays, nothing is
 * sent, `@` in the main chat offers the side chat, a side chat whose main chat is closed has no button, and axe finds
 * nothing.
 * Run: npm run build, then npm run test:e2e -- side-chat-result
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

const chat = (id: string, title: string, answer: string, more: object = {}) => ({
  id,
  agent: 'claude',
  cwd: project,
  projectId: 'p1',
  title,
  allowEdits: false,
  busy: false,
  messages: [
    { role: 'user', text: `Ask ${title}` },
    { role: 'agent', text: answer }
  ],
  ...more
})
const sideOf = (id: string, of: string, title: string, answer: string) => {
  const own = chat(id, `Pobocznie · ${title}`, answer, { dock: true, side: { of, title, context: 'Agent: before' } })
  const note = { role: 'tool', text: `Czat poboczny do „${title}”. Nic stąd nie trafia do głównej rozmowy.` }
  return { ...own, messages: [note, ...own.messages] }
}

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-side-result-'))
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([
      chat('main-dock', 'Stop times', 'Main answer in the panel.', { dock: true }),
      chat('main-pane', 'Timetable', 'Main answer in the pane.'),
      sideOf('side-lost', 'gone', 'Closed', 'Answer without a main chat.'),
      sideOf('side-pane', 'main-pane', 'Timetable', 'The pane has one cause.'),
      sideOf('side-dock', 'main-dock', 'Stop times', 'Two causes:\n\n- the cache\n- the rounding')
    ])
  )
}

const dock = (page: Page) => page.locator('.dock')
const field = (page: Page) => dock(page).locator('.composer-field > textarea')
const add = (page: Page) => dock(page).getByRole('button', { name: 'Add to the main conversation' })
const pick = async (page: Page, title: string) => {
  await dock(page).getByRole('button', { name: 'Conversations in this project' }).click()
  await page.locator('.tb-item .tb-row').getByText(title, { exact: true }).click()
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
  const { page } = launched
  if (!(await dock(page).isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await dock(page).getByText('the rounding').waitFor({ state: 'visible' })
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('an answer goes as a quote into the main chat of the panel, and nothing is sent', async () => {
  const { page } = launched
  await expect(dock(page).locator('.tool-line').first()).toContainText('Side chat on “Stop times”')
  await expect(add(page)).toHaveCount(1)
  const found = await new AxeBuilder({ page })
    .include('.dock')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  expect(found.violations.map((v) => v.id)).toEqual([])

  await add(page).focus()
  await page.keyboard.press('Enter')
  await expect(dock(page).getByText('Main answer in the panel.')).toBeVisible()
  await expect(field(page)).toHaveValue('From the side chat:\n> Two causes:\n> \n> - the cache\n> - the rounding\n\n')
  await expect(field(page)).toBeFocused()
  await page.keyboard.type('Fix both.')
  await expect(field(page)).toHaveValue(/rounding\n\nFix both\.$/)
  await expect(dock(page).locator('.bubble')).toHaveCount(2)
  await expect(add(page)).toHaveCount(0)
})

test('the main chat offers its side chat after @', async () => {
  const { page } = launched
  await field(page).fill('See @')
  await dock(page).getByRole('option', { name: '@Pobocznie · Stop times' }).click()
  await expect(dock(page).locator('.chat-mention')).toContainText('@Pobocznie · Stop times')
  await field(page).fill('')
})

test('an answer goes to the pane of a main chat that is not in the panel, after the text that is there', async () => {
  const { page } = launched
  const pane = page.locator('[data-pane="main-pane"] .composer-field > textarea')
  await page.keyboard.press('ControlOrMeta+2')
  await pane.fill('My draft')
  await pick(page, 'Pobocznie · Timetable')
  await add(page).click()
  await expect(pane).toHaveValue('My draft\n\nFrom the side chat:\n> The pane has one cause.\n\n')
  await expect(pane).toBeFocused()
  await pane.fill('')

  await page.keyboard.press('ControlOrMeta+4')
  await expect(pane).toHaveCount(0)
  await add(page).click()
  await expect(pane).toHaveValue('From the side chat:\n> The pane has one cause.\n\n')
  await expect(pane).toBeFocused()
})

test('a side chat whose main chat is closed has no button', async () => {
  const { page } = launched
  await pick(page, 'Pobocznie · Closed')
  await expect(dock(page).getByText('Answer without a main chat.')).toBeVisible()
  await expect(dock(page).getByRole('button', { name: 'Reply' })).toBeVisible()
  await expect(add(page)).toHaveCount(0)
})
