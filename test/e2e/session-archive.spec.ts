/*
 * End-to-end check of the session archive and of Undo in the built app, on a seeded project with one saved chat in the
 * agent panel and one in the panes, so no agent needs to be installed. The chat archived from its clock menu leaves the
 * sidebar and is read in the archive without a message field; Escape goes back, Restore brings it back with its pin.
 * The chat archived from the panel leaves the panel's list and Undo brings it back. Unpinning and settling offer Undo
 * too. An archived chat is still archived after a restart of the interface. An archived terminal session of a custom
 * agent (a small Node script) starts again with its resume command. axe finds nothing in the archive.
 * The helpers hide the notifications, so this spec shows them again.
 * Run: npm run build, then npm run test:e2e -- session-archive
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, QUIET_SETTINGS, setTheme, settle, THEMES, type Launched } from './helpers'

let launched: Launched
let project = ''

const chat = (id: string, title: string, answer: string, dock: boolean) => ({
  id,
  agent: 'claude',
  cwd: project,
  projectId: 'p1',
  title,
  allowEdits: true,
  busy: false,
  messages: [
    { role: 'user', text: `Work on ${title}` },
    { role: 'agent', text: answer }
  ],
  dock
})

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-archive-'))
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([
      chat('chat-panel', 'Stop times', 'The rounding happens twice.', true),
      chat('chat-pane', 'Release notes', 'The notes are ready.', false)
    ])
  )
  fs.writeFileSync(path.join(dir, 'session-park.json'), JSON.stringify({ 'chat-pane': { pinned: true } }))
  const script = path.join(project, 'agent.cjs')
  fs.writeFileSync(script, "console.log('resumed ' + process.argv[2]); setInterval(() => undefined, 1000)\n")
  const agent = { id: 'demo', name: 'Demo agent', command: 'node', args: [script], resumeArgs: [script, '{id}'] }
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({ language: 'en', tourDone: true, theme: 'light', ...QUIET_SETTINGS, customAgents: [agent] })
  )
  fs.writeFileSync(
    path.join(dir, 'session-archive.json'),
    JSON.stringify([
      {
        id: 'term-old',
        kind: 'custom:demo',
        cwd: project,
        projectId: 'p1',
        title: 'Import run',
        agentSession: 'session-42',
        at: Date.parse('2026-12-20T10:00:00Z'),
        park: { pinned: true }
      }
    ])
  )
}

const showToasts = (page: Page) => page.addStyleTag({ content: '.toasts.toasts { display: flex !important; }' })
const undo = (page: Page, text: string) => page.getByRole('alertdialog').filter({ hasText: text }).first()
const row = (page: Page, title: string) => page.locator('.ag-row').filter({ hasText: title })
const archive = (page: Page) => page.getByRole('region', { name: 'Session archive' })

test.beforeAll(async () => {
  launched = await launchApp(seed)
  await showToasts(launched.page)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('a chat moves to the archive from the sidebar, can be read there and comes back with its pin', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  const session = row(page, 'Release notes')
  await expect(session.getByRole('button', { name: 'Unpin the session' })).toBeAttached()

  await session.hover()
  await session.getByRole('button', { name: 'Snooze the session' }).click()
  await page.getByRole('button', { name: 'Move to the archive' }).click()
  await expect(session).toHaveCount(0)

  await page.getByRole('button', { name: /^Session archive/ }).click()
  await expect(archive(page).getByRole('textbox', { name: 'Search the archive' })).toBeFocused()
  const item = archive(page).getByRole('listitem').filter({ hasText: 'Release notes' })
  await expect(item).toContainText('demo')
  await expect(item).toContainText('Chat')

  await page.keyboard.type('nothing like it')
  await expect(archive(page)).toContainText('No session in the archive matches')
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('notes demo')
  await expect(item).toHaveCount(1)

  await item
    .getByRole('button', { name: /Release notes/ })
    .first()
    .click()
  await expect(archive(page).getByText('The notes are ready.')).toBeVisible()
  await expect(archive(page).getByRole('textbox')).toHaveCount(0)
  await expect(archive(page).getByRole('button', { name: 'Back to the archive' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(item.locator('[data-session]')).toBeFocused()

  await item.getByRole('button', { name: 'Restore: Release notes' }).click()
  await expect(archive(page)).toHaveCount(0)
  await expect(row(page, 'Release notes').getByRole('button', { name: 'Unpin the session' })).toBeAttached()
  await expect(page.getByText('The notes are ready.')).toBeVisible()
})

const archiveNotes = async (page: Page) => {
  const session = row(page, 'Release notes')
  await session.hover()
  await session.getByRole('button', { name: 'Snooze the session' }).click()
  await page.getByRole('button', { name: 'Move to the archive' }).click()
  await page.getByRole('button', { name: /^Session archive/ }).click()
}

test('a session restored from the archive can be archived again', async () => {
  const { page } = launched
  await archiveNotes(page)
  await expect(archive(page).getByRole('button', { name: 'Restore: Release notes' })).toBeVisible()
})

for (const theme of THEMES)
  test(`the archive has no accessibility violations in the ${theme} theme`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    const results = await new AxeBuilder({ page })
      .include('.inbox')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .setLegacyMode()
      .analyze()
    expect(results.violations.map((v) => v.id)).toEqual([])
  })

test('unpinning, settling and snoozing a session can be undone for a few seconds', async () => {
  const { page } = launched
  await setTheme(page, 'light')
  await showToasts(page)
  await archive(page).getByRole('button', { name: 'Restore: Release notes' }).click()
  const session = row(page, 'Release notes')
  const pinned = session.getByRole('button', { name: 'Unpin the session' })

  await session.hover()
  await pinned.click()
  await expect(session.getByRole('button', { name: 'Pin the session' })).toBeAttached()
  await undo(page, 'Session unpinned: Release notes.').getByRole('button', { name: 'Undo' }).click()
  await expect(pinned).toBeAttached()

  await session.hover()
  await session.getByRole('button', { name: 'Mark the session as settled' }).click()
  await undo(page, 'Session marked as settled: Release notes.').getByRole('button', { name: 'Undo' }).click()
  await expect(session.getByRole('button', { name: 'Mark the session as settled' })).toBeAttached()
  await expect(pinned).toBeAttached()

  await session.hover()
  await session.getByRole('button', { name: 'Snooze the session' }).click()
  await page.getByRole('button', { name: 'For good' }).click()
  await undo(page, 'Session snoozed: Release notes.').getByRole('button', { name: 'Undo' }).click()
  await expect(session.locator('.badge').filter({ hasText: /snoozed/i })).toHaveCount(0)
  await expect(pinned).toBeAttached()
})

test('a chat archived from the panel leaves its list, comes back with Undo and stays archived after a reload', async () => {
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  const dock = page.locator('.dock')
  const answer = dock.getByText('The rounding happens twice.')
  await expect(answer).toBeVisible()

  const archiveIt = async () => {
    await dock.getByRole('button', { name: 'Conversations in this project' }).click()
    await page.getByRole('button', { name: 'Move to the archive: Stop times' }).click()
    await expect(answer).toHaveCount(0)
    await page.keyboard.press('Escape')
  }
  await archiveIt()
  await undo(page, 'Session moved to the archive: Stop times.').getByRole('button', { name: 'Undo' }).click()
  await expect(answer).toBeVisible()

  await archiveIt()
  const saved = async () =>
    JSON.stringify(
      await page.evaluate(() =>
        (window as unknown as { skribly: { invoke: (m: string) => Promise<unknown> } }).skribly.invoke('chatsGet')
      )
    )
  await expect.poll(saved).toContain('"archived"')
  await page.reload()
  await page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
  await settle(page)
  await goTo(page, 'agents')
  await expect(answer).toHaveCount(0)
  await page.getByRole('button', { name: /^Session archive/ }).click()
  await archive(page).getByRole('button', { name: 'Restore: Stop times' }).click()
  await expect(answer).toBeVisible()
})

test('an archived terminal session starts again with the resume command of its agent and its pin', async () => {
  const { page } = launched
  await page.getByRole('button', { name: /^Session archive/ }).click()
  await archive(page).getByRole('button', { name: 'Restore: Import run' }).click()
  await expect(archive(page)).toHaveCount(0)
  await expect(row(page, 'Import run').getByRole('button', { name: 'Unpin the session' })).toBeAttached()
  const text = () =>
    page.evaluate(() =>
      (window as unknown as { skribly: { invoke: (m: string, id: string) => Promise<string> } }).skribly.invoke(
        'termRead',
        'term-old'
      )
    )
  await expect.poll(text).toContain('resumed session-42')

  await row(page, 'Import run').hover()
  await row(page, 'Import run').getByRole('button', { name: 'Snooze the session' }).click()
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: 'Move to the archive' }).click()
  await expect(row(page, 'Import run')).toHaveCount(0)
  await page.getByRole('button', { name: /^Session archive/ }).click()
  await archive(page).getByRole('button', { name: 'Delete from the archive: Import run' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(archive(page)).toContainText('The archive is empty')
  await page.keyboard.press('Escape')
})

test('deleting from the archive asks first', async () => {
  const { page } = launched
  await archiveNotes(page)
  const remove = archive(page).getByRole('button', { name: 'Delete from the archive: Release notes' })
  await remove.click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(remove).toBeVisible()
  await remove.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(archive(page)).toContainText('The archive is empty')
  await page.keyboard.press('Escape')
  await expect(archive(page)).toHaveCount(0)
})
