/*
 * End-to-end check of the lists on the left of the Agents, Tasks, Documents and Code views, on a seeded project with one
 * saved chat and one own task: the line next to the list is dragged, moved with the arrow keys and set back by a double
 * click, and the width is kept after a reload. A double click changes the name of a session and of a card in place and
 * opens the text of an own task.
 * Run: npm run build, then npm run test:e2e -- side-lists
 */

import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eachSequential } from '../../src/main/sequential'
import { goTo, launchApp, settle, type Launched } from './helpers'

let launched: Launched
let project = ''

const handle = (page: Page) => page.getByRole('main').getByRole('separator', { name: 'Resize the panel' })
const width = async (page: Page) =>
  Math.round((await page.locator('.split > :first-child').first().boundingBox())?.width ?? 0)

async function drag(page: Page, by: number): Promise<void> {
  const box = await handle(page).boundingBox()
  const [x, y] = [(box?.x ?? 0) + 4, (box?.y ?? 0) + 200]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + by / 2, y)
  await page.mouse.move(x + by, y)
  await page.mouse.up()
}

test.beforeAll(async () => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-lists-'))
  fs.mkdirSync(path.join(project, '.docs'))
  fs.writeFileSync(path.join(project, '.docs', 'README.md'), '# Demo\n')
  const task = path.join(project, '.skribly', 'tasks', 'T-1')
  fs.mkdirSync(task, { recursive: true })
  fs.writeFileSync(path.join(task, 'meta.json'), JSON.stringify({ key: 'T-1', title: 'Count the basket' }))
  fs.writeFileSync(path.join(task, 'TASK.md'), '# T-1 — Count the basket\n')
  launched = await launchApp((dir) => {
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
          id: 'chat-1',
          agent: 'claude',
          cwd: project,
          projectId: 'p1',
          title: 'Basket',
          allowEdits: false,
          busy: false,
          messages: [{ role: 'user', text: 'Work on the basket' }]
        }
      ])
    )
  })
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('every list on the left is resized with the pointer and the keyboard', async () => {
  const { page } = launched
  await eachSequential(['agents', 'tasks', 'documents', 'code'], async (view) => {
    await goTo(page, view)
    await expect(handle(page)).toBeVisible()
    const usual = await width(page)
    await drag(page, 60)
    expect(await width(page)).toBe(usual + 60)
    await handle(page).focus()
    await page.keyboard.press('ArrowLeft')
    expect(await width(page)).toBe(usual + 44)
    await handle(page).dblclick()
    expect(await width(page)).toBe(usual)
  })
})

test('the width is kept after a reload', async () => {
  const { page } = launched
  await goTo(page, 'tasks')
  const usual = await width(page)
  await drag(page, -100)
  await page.reload()
  await page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
  await settle(page, 300)
  await goTo(page, 'tasks')
  expect(await width(page)).toBe(usual - 100)
})

test('a double click changes the name of a session and of a card', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  const row = page.locator('.ws-side .ag-row')
  await row.hover()
  expect((await row.getByText('Basket').boundingBox())?.width).toBeGreaterThan(40)
  await row.getByText('Basket').dblclick()
  const name = page.getByRole('textbox', { name: 'Session name' })
  await expect(name).toBeFocused()
  expect((await name.boundingBox())?.width).toBeGreaterThan(120)
  await name.fill('Taxes')
  await name.press('Enter')
  await expect(row.locator('.ellipsis').first()).toHaveText('Taxes')
  await row.hover()
  await row.getByRole('button', { name: 'Order and group of the session' }).click()
  await page.getByRole('button', { name: 'Rename' }).click()
  await expect(name).toHaveValue('Taxes')
  await name.press('Escape')
  await expect(name).toHaveCount(0)

  const cards = page.locator('.agents-tabs .tab')
  if (!(await cards.count())) await page.locator('.ws-side .ws-row').first().click()
  await cards.first().getByTitle('Double-click to rename').dblclick()
  const title = page.getByRole('textbox', { name: 'Tab name' })
  await expect(title).toBeFocused()
  await title.fill('Shop')
  await title.press('Enter')
  await expect(cards.first()).toContainText('Shop')
})

test('a double click on an own task opens its text', async () => {
  const { page } = launched
  await goTo(page, 'tasks')
  const task = page.locator('[data-tour="tasks-list"]').getByRole('button', { name: /Count the basket/ })
  await task.dblclick()
  await expect(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue('Count the basket')
})
