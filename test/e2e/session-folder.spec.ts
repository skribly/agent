/*
 * End-to-end check of moving a chat to another project and of the repair of a session whose folder is gone, in the
 * built app on seeded projects, chats and one saved terminal session of a custom agent (a small Node script), so no
 * agent needs to be installed. A chat of the panel moves to the second project and stays open there with its messages.
 * A chat whose folder is gone offers the three choices: checking again says the folder is still missing and hides the
 * offer once it is back, another folder and an empty one without the project make it go away too. The terminal starts
 * again with the resume command of its agent after its folder came back. axe finds nothing in the offer in any theme.
 * The native folder dialog is replaced; the helpers hide the notifications, so this spec shows them again.
 * Run: npm run build, then npm run test:e2e -- session-folder
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, QUIET_SETTINGS, setTheme, THEMES, type Launched } from './helpers'

let launched: Launched
let root = ''

const at = (name: string): string => path.join(root, name)

const chat = (id: string, title: string, cwd: string, projectId: string, dock: boolean) => ({
  id,
  agent: 'claude',
  cwd,
  projectId,
  title,
  allowEdits: true,
  busy: false,
  messages: [
    { role: 'user', text: `Work on ${title}` },
    { role: 'agent', text: `${title} is ready.` }
  ],
  dock
})

const seed = (dir: string): void => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-folder-'))
  fs.mkdirSync(at('shop'))
  fs.mkdirSync(at('site'))
  const project = (id: string, name: string) => ({
    id,
    name,
    path: at(name),
    color: '#2563eb',
    addedAt: '2026-12-01T10:00:00Z',
    config: {}
  })
  fs.writeFileSync(path.join(dir, 'projects.json'), JSON.stringify([project('p1', 'shop'), project('p2', 'site')]))
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([
      chat('chat-panel', 'Stop times', at('shop'), 'p1', true),
      chat('chat-site', 'Site map', at('site'), 'p2', true),
      chat('chat-pane', 'Release notes', at('old-notes'), 'p1', false)
    ])
  )
  const script = at('agent.cjs')
  fs.writeFileSync(script, "console.log('resumed ' + process.argv[2]); setInterval(() => undefined, 1000)\n")
  const agent = { id: 'demo', name: 'Demo agent', command: 'node', args: [script], resumeArgs: [script, '{id}'] }
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({ language: 'en', tourDone: true, theme: 'light', ...QUIET_SETTINGS, customAgents: [agent] })
  )
  fs.writeFileSync(
    path.join(dir, 'sessions.json'),
    JSON.stringify([
      {
        id: 'term-old',
        kind: 'custom:demo',
        cwd: at('old-import'),
        projectId: 'p1',
        title: 'Import run',
        agentSession: 'session-42'
      }
    ])
  )
}

const showToasts = (page: Page) => page.addStyleTag({ content: '.toasts.toasts { display: flex !important; }' })
const toast = (page: Page, text: string | RegExp) => page.getByRole('alertdialog').filter({ hasText: text }).first()
const row = (page: Page, title: string) => page.locator('.ag-row').filter({ hasText: title })
const pane = (page: Page, id: string) => page.locator(`[data-pane="${id}"]`)
const offer = (page: Page, id: string) => pane(page, id).getByRole('region', { name: 'Session folder missing' })

const chooseFolder = (folder: string) =>
  launched.app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [chosen] })) as typeof dialog.showOpenDialog
  }, folder)

test.beforeAll(async () => {
  launched = await launchApp(seed)
  await showToasts(launched.page)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(root, { recursive: true, force: true })
})

test('a chat of the panel moves to another project with its messages and stays open', async () => {
  const { page } = launched
  await goTo(page, 'home')
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  const dock = page.locator('.dock')
  await expect(dock.getByText('Stop times is ready.')).toBeVisible()
  await expect(dock.getByRole('region', { name: 'Session folder missing' })).toHaveCount(0)

  await dock.getByRole('button', { name: 'Move to another project' }).focus()
  await page.keyboard.press('Enter')
  const target = page.locator('.tb-popover').getByRole('button', { name: 'site' })
  await expect(target).toBeVisible()
  await target.focus()
  await page.keyboard.press('Enter')
  await expect(toast(page, 'Chat moved to the project site.')).toBeVisible()
  await expect(dock.getByText('Stop times is ready.')).toBeVisible()

  await dock.getByRole('button', { name: 'Conversations in this project' }).click()
  await expect(page.locator('.tb-popover')).toContainText('Stop times')
  await expect(page.locator('.tb-popover')).toContainText('Site map')
  await page.keyboard.press('Escape')
})

test('a chat whose folder is gone offers three ways on', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  await row(page, 'Release notes').click({ position: { x: 30, y: 10 } })
  const missing = offer(page, 'chat-pane')
  await expect(missing).toContainText(at('old-notes'))
  await expect(missing.getByRole('button')).toHaveText([
    'Choose another folder…',
    'Continue without the project',
    'Check again'
  ])
})

for (const theme of THEMES.toReversed())
  test(`axe finds nothing in the offer in the ${theme} theme`, async () => {
    const { page } = launched
    await goTo(page, 'agents')
    await row(page, 'Release notes').click({ position: { x: 30, y: 10 } })
    await setTheme(page, theme)
    const results = await new AxeBuilder({ page })
      .include('.folder-repair')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .setLegacyMode()
      .analyze()
    expect(results.violations.map((v) => v.id)).toEqual([])
    await showToasts(page)
  })

test('checking again hides the offer only once the folder is back', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  await row(page, 'Release notes').click({ position: { x: 30, y: 10 } })
  const missing = offer(page, 'chat-pane')
  await missing.getByRole('button', { name: 'Check again' }).click()
  await expect(toast(page, 'The folder is still missing')).toBeVisible()
  await expect(missing).toBeVisible()

  fs.mkdirSync(at('old-notes'))
  await missing.getByRole('button', { name: 'Check again' }).click()
  await expect(missing).toHaveCount(0)
  await expect(pane(page, 'chat-pane').getByRole('textbox')).toBeFocused()

  fs.rmdirSync(at('old-notes'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(missing).toBeVisible()
})

test('the chat goes on in a chosen folder and then without a project', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  await row(page, 'Release notes').click({ position: { x: 30, y: 10 } })
  await chooseFolder(at('site'))
  await offer(page, 'chat-pane').getByRole('button', { name: 'Choose another folder…' }).click()
  await expect(offer(page, 'chat-pane')).toHaveCount(0)
  await expect(pane(page, 'chat-pane').getByText('Release notes is ready.')).toBeVisible()
  await expect(page.locator('.ws-row.active')).toHaveAttribute('title', at('site').replaceAll('\\', '/'))

  fs.renameSync(at('site'), at('site-away'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await offer(page, 'chat-pane').getByRole('button', { name: 'Continue without the project' }).click()
  await expect(offer(page, 'chat-pane')).toHaveCount(0)
  await expect(pane(page, 'chat-pane').getByText('Chat without a project.')).toBeVisible()
  await expect(pane(page, 'chat-pane').getByText('Release notes is ready.')).toBeVisible()
  fs.renameSync(at('site-away'), at('site'))
})

test('a terminal session starts again with its resume command once its folder is back', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  await row(page, 'Import run').click({ position: { x: 30, y: 10 } })
  const missing = offer(page, 'term-old')
  await expect(missing).toContainText(at('old-import'))
  await missing.getByRole('button', { name: 'Check again' }).click()
  await expect(toast(page, 'The folder is still missing')).toBeVisible()

  fs.mkdirSync(at('old-import'))
  await missing.getByRole('button', { name: 'Check again' }).click()
  await expect(missing).toHaveCount(0)
  await expect(pane(page, 'term-old')).not.toContainText('folder missing')
  const text = () =>
    page.evaluate(() =>
      (window as unknown as { skribly: { invoke: (m: string, id: string) => Promise<string> } }).skribly.invoke(
        'termRead',
        'term-old'
      )
    )
  await expect.poll(text).toContain('resumed session-42')
  await expect.poll(text).toContain('resuming the Demo agent session')
})
