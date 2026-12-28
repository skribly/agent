/*
 * End-to-end check of the order of sessions set by hand in the sidebar of the Agents view, on a seeded project with four
 * saved chats, so no agent needs to be installed: drag a session with the mouse, move one with Alt+↑ and Alt+↓ and keep
 * the focus on its button, move one from its menu, keep a pinned session first, and find the order again after a restart
 * of the app. axe runs over the sidebar with the menu open.
 * Run: npm run build, then npm run test:e2e -- session-order
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, type Launched } from './helpers'

const TITLES = ['Alpha', 'Beta', 'Gamma', 'Delta']
const PARKS = 'session-park.json'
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
  const chats = TITLES.map((title) => ({
    id: `chat-${title.toLowerCase()}`,
    agent: 'claude',
    cwd: project,
    projectId: 'p1',
    title,
    allowEdits: false,
    busy: false,
    messages: [{ role: 'user', text: `Work on ${title}` }]
  }))
  fs.writeFileSync(path.join(dir, 'chats.json'), JSON.stringify(chats))
}

const rows = (page: Page) => page.locator('.ws-side .ag-row')
const row = (page: Page, title: string) => rows(page).filter({ hasText: title })
const expectOrder = async (page: Page, ...titles: string[]): Promise<void> => {
  await expect(rows(page)).toHaveCount(titles.length)
  await expect(rows(page).locator('.ellipsis')).toHaveText(titles)
}

async function openMenu(page: Page, title: string): Promise<void> {
  await row(page, title).hover()
  await row(page, title).getByRole('button', { name: 'Order and group of the session' }).click()
}

test.beforeAll(async () => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-order-'))
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('a session is dragged to a new place', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  await expectOrder(page, 'Alpha', 'Beta', 'Gamma', 'Delta')
  await row(page, 'Delta').dragTo(row(page, 'Alpha'), { targetPosition: { x: 20, y: 2 } })
  await expectOrder(page, 'Delta', 'Alpha', 'Beta', 'Gamma')
  await expect(rows(page).and(page.locator('[data-drop]'))).toHaveCount(0)
})

test('Alt and the arrows move a session, and the focus stays on its button', async () => {
  const { page } = launched
  const button = row(page, 'Gamma').getByRole('button', { name: 'Order and group of the session' })
  await button.focus()
  await page.keyboard.press('Alt+ArrowUp')
  await expectOrder(page, 'Delta', 'Alpha', 'Gamma', 'Beta')
  await expect(page.locator('.ws-side output')).toHaveText('Position 3 of 4')
  await expect(button).toBeFocused()
  await page.keyboard.press('Alt+ArrowUp')
  await page.keyboard.press('Alt+ArrowUp')
  await expectOrder(page, 'Gamma', 'Delta', 'Alpha', 'Beta')
  await page.keyboard.press('Alt+ArrowUp')
  await expectOrder(page, 'Gamma', 'Delta', 'Alpha', 'Beta')
  await page.keyboard.press('Alt+ArrowDown')
  await expectOrder(page, 'Delta', 'Gamma', 'Alpha', 'Beta')
  await expect(button).toBeFocused()
})

test('the menu moves a session, and a pinned one stays first', async () => {
  const { page } = launched
  await openMenu(page, 'Delta')
  await expect(page.getByRole('button', { name: /^Move up/ })).toBeDisabled()
  const results = await new AxeBuilder({ page })
    .include('.ws-side')
    .include('.tb-popover')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  await page.getByRole('button', { name: /^Move down/ }).click()
  await expectOrder(page, 'Gamma', 'Delta', 'Alpha', 'Beta')

  await row(page, 'Beta').hover()
  await row(page, 'Beta').getByRole('button', { name: 'Pin the session' }).click()
  await expectOrder(page, 'Beta', 'Gamma', 'Delta', 'Alpha')
  await row(page, 'Alpha').dragTo(row(page, 'Beta'), { targetPosition: { x: 20, y: 2 } })
  await expectOrder(page, 'Beta', 'Alpha', 'Gamma', 'Delta')
})

test('the order is there after a restart and can be forgotten', async () => {
  await expect.poll(() => fs.existsSync(path.join(data, PARKS))).toBe(true)
  await expect
    .poll(() => (JSON.parse(fs.readFileSync(path.join(data, PARKS), 'utf8')) as Record<string, unknown>)['chat-gamma'])
    .toEqual({ order: 3 })
  const saved = fs.readFileSync(path.join(data, PARKS), 'utf8')
  await launched.close()
  launched = await launchApp((dir) => {
    seed(dir)
    fs.writeFileSync(path.join(dir, PARKS), saved)
  })
  const { page } = launched
  await goTo(page, 'agents')
  await expectOrder(page, 'Beta', 'Alpha', 'Gamma', 'Delta')
  await openMenu(page, 'Alpha')
  await page.getByRole('button', { name: 'Restore the default order' }).click()
  await expectOrder(page, 'Beta', 'Alpha', 'Gamma', 'Delta')
  await row(page, 'Beta').hover()
  await row(page, 'Beta').getByRole('button', { name: 'Unpin the session' }).click()
  await expectOrder(page, 'Alpha', 'Beta', 'Gamma', 'Delta')
})
