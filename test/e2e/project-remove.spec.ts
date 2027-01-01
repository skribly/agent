/*
 * End-to-end check of taking a project off the list in the built app, from the three places that show projects: the
 * project menu in the title bar, the dashboard and the Agents sidebar. Each press asks first; cancelling keeps the
 * project. Removing the current project switches to another one, its chats move under Other directories, and the
 * folders with their files stay on the disk. Choosing a project in the sidebar or in the project menu opens its
 * workspace, and a session is deleted from its row, also after a question. A directory that belongs to no project leaves
 * the list with its sessions after a question, and a double click on a tab names it. axe finds nothing in the question.
 * Run: npm run build, then npm run test:e2e -- project-remove
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, type Launched } from './helpers'

let launched: Launched
let root = ''
let data = ''

const NAMES = ['shop', 'site', 'docs', 'tools']

const seed = (dir: string): void => {
  data = dir
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-remove-'))
  const projects = NAMES.map((name, i) => {
    const folder = path.join(root, name)
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder, 'keep.txt'), name)
    return { id: `p${i}`, name, path: folder, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
  })
  fs.writeFileSync(path.join(dir, 'projects.json'), JSON.stringify(projects))
  const chat = (id: string, title: string) => ({
    id,
    title,
    agent: 'claude',
    cwd: path.join(root, 'tools'),
    projectId: 'p3',
    allowEdits: false,
    busy: false,
    messages: [{ role: 'user', text: title }],
    dock: false
  })
  fs.writeFileSync(path.join(dir, 'chats.json'), JSON.stringify([chat('c1', 'Old chat'), chat('c2', 'Kept chat')]))
}

const saved = () =>
  (JSON.parse(fs.readFileSync(path.join(data, 'projects.json'), 'utf8')) as { name: string }[]).map((p) => p.name)
const picker = (page: Page) => page.locator('.project-picker')
const removeButton = (name: string) => ({ name: `Remove from list: ${name}`, exact: true })
const answer = async (page: Page, button: string) => {
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: button, exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(root, { recursive: true, force: true })
})

test('a project can be chosen in the Agents sidebar and in the project menu', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  const group = (name: string) => page.locator('.ws-group').filter({ hasText: name })
  await group('tools').getByRole('button', { name: 'tools', exact: true }).click()
  await expect(picker(page).getByRole('button')).toHaveText('tools')
  await expect(group('tools').locator('.ws-row.active')).toHaveCount(1)

  await picker(page).getByRole('button').click()
  await picker(page).locator('.list-item').filter({ hasText: 'shop' }).click()
  await expect(picker(page).getByRole('button')).toHaveText('shop')
  await expect(group('shop').locator('.ws-row.active')).toHaveCount(1)
  await expect(group('tools').locator('.ws-row.active')).toHaveCount(0)
})

test('a session is deleted from its row after a question', async () => {
  const { page } = launched
  const row = (title: string) => page.locator('.ag-row').filter({ hasText: title })
  const press = async () => {
    await row('Old chat').hover()
    await row('Old chat').getByRole('button', { name: 'Delete session: Old chat', exact: true }).click()
  }
  await press()
  await answer(page, 'Cancel')
  await expect(row('Old chat')).toHaveCount(1)
  await press()
  await answer(page, 'Delete')
  await expect(row('Old chat')).toHaveCount(0)
  await expect(row('Kept chat')).toHaveCount(1)
})

test('the project menu asks, and the current project gives way to another one', async () => {
  const { page } = launched
  await expect(picker(page).getByRole('button')).toHaveText('shop')
  await picker(page).getByRole('button').click()
  await picker(page).getByRole('button', removeButton('shop')).click()
  const results = await new AxeBuilder({ page }).include('[role="dialog"]').setLegacyMode().analyze()
  expect(results.violations.map((v) => v.id)).toEqual([])
  await answer(page, 'Cancel')
  expect(saved()).toEqual(NAMES)

  await picker(page).getByRole('button').click()
  await picker(page).getByRole('button', removeButton('shop')).click()
  await answer(page, 'Remove from list')
  await expect(picker(page).getByRole('button')).toHaveText('site')
  expect(saved()).toEqual(['site', 'docs', 'tools'])
})

test('the dashboard and the Agents sidebar remove a project, and every folder stays', async () => {
  const { page } = launched
  await goTo(page, 'home')
  await page.locator('main').getByRole('button', removeButton('docs')).click()
  await answer(page, 'Remove from list')
  await expect(page.locator('main').getByText(path.join(root, 'docs'))).toHaveCount(0)

  await goTo(page, 'agents')
  const group = page.locator('.ws-group').filter({ has: page.getByRole('button', { name: 'tools', exact: true }) })
  await group.locator('.ws-head').hover()
  await group.getByRole('button', removeButton('tools')).click()
  await answer(page, 'Remove from list')
  await expect(group).toHaveCount(0)
  await expect(page.locator('.ws-group').filter({ hasText: 'shop' })).toHaveCount(0)
  await expect(page.locator('.ws-group').filter({ hasText: 'Other directories' })).toContainText('Kept chat')
  await expect(picker(page).getByRole('button')).toHaveText('site')
  expect(saved()).toEqual(['site'])
  for (const name of NAMES) expect(fs.readFileSync(path.join(root, name, 'keep.txt'), 'utf8')).toBe(name)
})

test('a tab is named in a dialog, and another directory leaves the list', async () => {
  const { page } = launched
  const other = page.locator('.ws-group').filter({ hasText: 'Other directories' })
  await other.locator('.ws-row').filter({ hasText: '/tools' }).click()
  await page.locator('.agents-tabs .tab').first().dblclick()
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('Left over')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.agents-tabs')).toContainText('Left over')

  const press = async () => {
    await other.locator('.ws-row').filter({ hasText: '/tools' }).hover()
    await other.getByRole('button', { name: /^Remove directory from the list: .*tools$/ }).click()
  }
  await press()
  await answer(page, 'Cancel')
  await expect(other).toContainText('Kept chat')
  await press()
  await answer(page, 'Remove from list')
  await expect(other).toHaveCount(0)
  expect(fs.readFileSync(path.join(root, 'tools', 'keep.txt'), 'utf8')).toBe('tools')
})
