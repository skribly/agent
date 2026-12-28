/*
 * End-to-end check of files dropped on a session row in the sidebar of the Agents view, on a seeded project with saved
 * chats and a plain shell, so no agent needs to be installed: the row is marked while the files are over it, the chat
 * opens with the files on its composer, also when another pane of the same tab was maximised, a drag without files is
 * left alone and the shell takes no files. The drag events carry real files.
 * Run: npm run build, then npm run test:e2e -- session-drop
 */

import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, settle, type Launched } from './helpers'

let launched: Launched
let temp = ''

const seed = (dir: string): void => {
  const project = path.join(temp, 'demo')
  const chat = (title: string) => ({
    id: `chat-${title.toLowerCase()}`,
    agent: 'claude',
    cwd: project,
    projectId: 'p1',
    title,
    allowEdits: false,
    busy: false,
    messages: [{ role: 'user', text: `Work on ${title}` }]
  })
  fs.mkdirSync(path.join(project, 'docs'), { recursive: true })
  fs.writeFileSync(path.join(project, 'docs', 'inside.md'), '# Inside\n')
  fs.writeFileSync(path.join(project, 'my notes.txt'), 'notes\n')
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  fs.writeFileSync(path.join(dir, 'chats.json'), JSON.stringify(['Alpha', 'Beta', 'Gamma', 'Delta'].map(chat)))
}

const row = (page: Page, title: string) => page.locator('.ws-side .ag-row').filter({ hasText: title })
const pane = (page: Page, id: string) => page.locator(`[data-pane="${id}"]`)
const chips = (page: Page, id: string) => pane(page, id).locator('.file-chips .badge')

async function drag(
  page: Page,
  title: string,
  type: 'dragover' | 'dragleave' | 'drop',
  files: string[]
): Promise<void> {
  await page.locator('#e2e-files').setInputFiles(files)
  await row(page, title).evaluate((el, name) => {
    const data = new DataTransfer()
    for (const file of document.querySelector<HTMLInputElement>('#e2e-files')?.files ?? []) data.items.add(file)
    if (!data.files.length) data.setData('text/plain', 'only text')
    el.dispatchEvent(new DragEvent(name, { dataTransfer: data, bubbles: true, cancelable: true }))
  }, type)
}

test.beforeAll(async () => {
  temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-drop-'))
  launched = await launchApp(seed)
  const { page } = launched
  await page.evaluate(
    async (cwd) => {
      const { skribly } = window as unknown as { skribly: { invoke: (m: string, a?: unknown) => Promise<unknown> } }
      await skribly.invoke('termCreate', { kind: 'shell', cwd, projectId: 'p1', title: 'plain shell' })
    },
    path.join(temp, 'demo')
  )
  await page.reload()
  await page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
  await settle(page, 300)
  await goTo(page, 'agents')
  await expect(page.locator('.ws-side .ag-row')).toHaveCount(5)
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.id = 'e2e-files'
    input.hidden = true
    document.body.append(input)
  })
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(temp, { recursive: true, force: true })
})

test('the row is marked while files are over it, and only then', async () => {
  const { page } = launched
  const marked = page.locator('.ag-row[data-files-over]')
  await drag(page, 'Alpha', 'dragover', [path.join(temp, 'demo', 'my notes.txt')])
  await expect(marked).toHaveCount(1)
  await expect(marked).toContainText('Alpha')
  await drag(page, 'Alpha', 'dragleave', [])
  await expect(marked).toHaveCount(0)
  await drag(page, 'Alpha', 'dragover', [])
  await expect(marked).toHaveCount(0)
})

test('a dropped file opens the chat and is attached to its composer', async () => {
  const { page } = launched
  await row(page, 'Delta').click({ position: { x: 14, y: 10 } })
  await expect(pane(page, 'chat-delta')).toBeVisible()
  await expect(pane(page, 'chat-alpha')).toHaveCount(0)
  await drag(page, 'Alpha', 'drop', [path.join(temp, 'demo', 'my notes.txt')])
  await expect(pane(page, 'chat-alpha')).toBeVisible()
  await expect(chips(page, 'chat-alpha')).toHaveText(/my notes\.txt/)
  await expect(pane(page, 'chat-alpha').locator('.composer-box textarea').first()).toBeFocused()
  await expect(page.locator('.ag-row[data-files-over]')).toHaveCount(0)
  await expect(page.locator('.file-chips .badge')).toHaveCount(1)
})

test('a file dropped on a session behind a maximised pane shows that session', async () => {
  const { page } = launched
  await pane(page, 'chat-alpha').getByRole('button', { name: 'Maximize' }).click()
  await expect(pane(page, 'chat-beta')).toHaveCount(0)
  await drag(page, 'Beta', 'drop', [path.join(temp, 'demo', 'docs', 'inside.md')])
  await expect(pane(page, 'chat-beta')).toBeVisible()
  await expect(chips(page, 'chat-beta')).toHaveText(/inside\.md/)
})

test('a plain shell takes no files and does not open', async () => {
  const { page } = launched
  await drag(page, 'plain shell', 'dragover', [path.join(temp, 'demo', 'my notes.txt')])
  await expect(page.locator('.ag-row[data-files-over]')).toHaveCount(0)
  await drag(page, 'plain shell', 'drop', [path.join(temp, 'demo', 'my notes.txt')])
  await expect(pane(page, 'chat-beta')).toBeVisible()
  await expect(page.locator('.file-chips .badge')).toHaveCount(1)
})
