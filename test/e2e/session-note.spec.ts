/*
 * End-to-end check of the note on a session, in the built app on a seeded project with two saved chats, so no agent
 * needs to be installed. The note is written from the menu on the row of a session, the row shows its sign, the session
 * goes to the archive with it, the search of the archive finds the session by a word that stands only in the note, and
 * Restore brings the session back with the note. axe runs over the sidebar with the note open.
 * Run: npm run build, then npm run test:e2e -- session-note
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, openSessionMenu, sessionRow, type Launched } from './helpers'

const NOTE = 'Waits for the invoice from the printer'
let launched: Launched
let project = ''

const seed = (dir: string): void => {
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  const chats = ['Alpha', 'Beta'].map((title) => ({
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

const sign = (page: Page, title: string) => sessionRow(page, title).getByText(`Note on the session: ${NOTE}`)
const archive = (page: Page) => page.getByRole('region', { name: 'Session archive' })

const archiveSession = async (page: Page, title: string) => {
  await openSessionMenu(page, title)
  await page.getByRole('button', { name: 'Move to the archive' }).click()
  await expect(sessionRow(page, title)).toHaveCount(0)
}

test.beforeAll(async () => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-note-'))
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('a note goes with its session to the archive, is searched there and comes back', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  await expect(sign(page, 'Alpha')).toHaveCount(0)

  await openSessionMenu(page, 'Alpha')
  await page.getByRole('button', { name: 'Session label and note' }).click()
  await page.getByRole('textbox', { name: 'Note on the session' }).fill(NOTE)
  const results = await new AxeBuilder({ page })
    .include('.ws-side')
    .include('.tb-popover')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  await page.getByRole('button', { name: 'Save the note' }).click()
  await expect(sign(page, 'Alpha')).toBeAttached()
  await expect(sign(page, 'Beta')).toHaveCount(0)

  await archiveSession(page, 'Alpha')
  await archiveSession(page, 'Beta')

  await page.getByRole('button', { name: /^Session archive/ }).click()
  const items = archive(page).getByRole('listitem')
  await expect(items).toHaveCount(2)
  await archive(page).getByRole('textbox', { name: 'Search the archive' }).fill('invoice')
  await expect(items).toHaveCount(1)
  await expect(items).toContainText('Alpha')
  await expect(items).toContainText(NOTE)

  await archive(page).getByRole('button', { name: 'Restore: Alpha' }).click()
  await expect(archive(page)).toHaveCount(0)
  await expect(sign(page, 'Alpha')).toBeAttached()
  await openSessionMenu(page, 'Alpha')
  await page.getByRole('button', { name: 'Session label and note' }).click()
  await expect(page.getByRole('textbox', { name: 'Note on the session' })).toHaveValue(NOTE)
})
