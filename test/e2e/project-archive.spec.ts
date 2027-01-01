/*
 * End-to-end check of archiving a project in the built app on two seeded projects, one of them with a chat in the
 * panes. Archiving it in Settings switches the app to the other project, moves the focus to the list of archived
 * projects, and takes the project out of the project picker, the dashboard and the New session dialog. Its chat stays
 * in the sidebar under the project with an "archived" mark, its settings stay in projects.json, and a restart of the
 * interface keeps the state. Restoring brings the project back to the pickers. axe finds nothing in the list.
 * Run: npm run build, then npm run test:e2e -- project-archive
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, setTheme, settle, THEMES, type Launched } from './helpers'

let launched: Launched
let root = ''
let data = ''

const seed = (dir: string): void => {
  data = dir
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-projects-'))
  const project = (id: string, name: string) => {
    fs.mkdirSync(path.join(root, name))
    return {
      id,
      name,
      path: path.join(root, name),
      color: '#2563eb',
      addedAt: '2026-12-01T10:00:00Z',
      config: { baseBranch: 'develop', checks: ['npm test'] }
    }
  }
  fs.writeFileSync(path.join(dir, 'projects.json'), JSON.stringify([project('p1', 'shop'), project('p2', 'site')]))
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([
      {
        id: 'chat-pane',
        agent: 'claude',
        cwd: path.join(root, 'shop'),
        projectId: 'p1',
        title: 'Release notes',
        allowEdits: true,
        busy: false,
        messages: [
          { role: 'user', text: 'Write the notes' },
          { role: 'agent', text: 'The notes are ready.' }
        ],
        dock: false
      }
    ])
  )
}

const picker = (page: Page) => page.locator('.project-picker')
const archived = (page: Page) => page.getByRole('region', { name: 'Archived projects' })
const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'projects.json'), 'utf8')) as { archived?: boolean }[]

const openProjects = async (page: Page) => {
  await goTo(page, 'settings')
  await page.getByRole('button', { name: /^Projects/ }).click()
}

const offered = async (page: Page) => {
  await picker(page).getByRole('button').click()
  const names = await picker(page).locator('[role="listbox"] .list-item .grow > div:first-child').allTextContents()
  await page.mouse.click(5, 500)
  return names
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(root, { recursive: true, force: true })
})

test('archiving the current project switches to another one and takes it out of the pickers', async () => {
  const { page } = launched
  expect(await offered(page)).toEqual(['shop', 'site'])
  await openProjects(page)
  await expect(archived(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Archive', exact: true }).click()

  await expect(archived(page)).toBeFocused()
  await expect(archived(page).getByRole('listitem')).toContainText('shop')
  await expect(picker(page).getByRole('button')).toHaveText('site')
  expect(await offered(page)).toEqual(['site'])
  expect(saved()[0]).toMatchObject({ archived: true, config: { baseBranch: 'develop', checks: ['npm test'] } })

  await goTo(page, 'home')
  await expect(page.locator('main').getByRole('button', { name: /site/ }).first()).toBeVisible()
  await expect(page.locator('main').getByText(path.join(root, 'shop'))).toHaveCount(0)
})

test('the sessions of an archived project stay in the sidebar and a new session does not offer it', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  const group = page.locator('.ws-group').filter({ hasText: 'shop' })
  await expect(group).toContainText('archived')
  await page.locator('.ws-group').filter({ hasText: 'site' }).locator('.ws-row').first().click()
  await page.getByRole('button', { name: 'New session', exact: true }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog
    .getByRole('button', { name: /Project/ })
    .first()
    .click()
  await expect(page.getByRole('option')).toHaveText(['site'])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option')).toHaveCount(0)
  await dialog.press('Escape')
  await expect(dialog).toHaveCount(0)

  await group.locator('.ag-row').click({ position: { x: 30, y: 10 } })
  await expect(page.locator('[data-pane="chat-pane"]').getByText('The notes are ready.')).toBeVisible()
})

for (const theme of THEMES.toReversed())
  test(`axe finds nothing in the list of archived projects in the ${theme} theme`, async () => {
    const { page } = launched
    await openProjects(page)
    await setTheme(page, theme)
    const results = await new AxeBuilder({ page })
      .include('#archived-projects')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .setLegacyMode()
      .analyze()
    expect(results.violations.map((v) => v.id)).toEqual([])
  })

test('a project stays archived after a restart and comes back with one press', async () => {
  const { page } = launched
  await page.reload()
  await page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
  await settle(page)
  await expect(picker(page).getByRole('button')).toHaveText('site')
  await openProjects(page)
  await archived(page).getByRole('button', { name: 'Restore the project: shop' }).click()
  await expect(archived(page)).toHaveCount(0)
  await expect(page.locator('[data-project="p1"]').getByRole('button')).toBeFocused()
  expect(await offered(page)).toEqual(['shop', 'site'])
  expect(saved()[0]).not.toHaveProperty('archived')
})
