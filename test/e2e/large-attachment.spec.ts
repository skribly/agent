/*
 * End-to-end check of files over the 25 MB limit in the agent panel composer of the built app, on a seeded chat, so no
 * agent needs to be installed. A small file pasted, dropped or picked with the paperclip becomes a chip; a large one of
 * any kind goes into the draft as its path, in quotes when it has a space, and never becomes a chip. A large file that
 * has no path is refused and the draft stays as it was.
 * Run: npm run build, then npm run test:e2e -- large-attachment
 */

import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, type Launched } from './helpers'

const OVER = 25 * 1024 * 1024 + 1
let launched: Launched
let project = ''
let small = ''
let archive = ''
let video = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-large-'))
  small = path.join(project, 'notes.txt')
  archive = path.join(project, 'big.zip')
  video = path.join(project, 'my video.mp4')
  fs.writeFileSync(small, 'hello\n')
  for (const file of [archive, video]) {
    fs.writeFileSync(file, '')
    fs.truncateSync(file, OVER)
  }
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
        id: 'chat-now',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Current work',
        allowEdits: true,
        busy: false,
        messages: [],
        dock: true
      }
    ])
  )
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await composer(page).waitFor({ state: 'visible' })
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
  fs.rmSync(project, { recursive: true, force: true })
})

const composer = (page: Page) => page.locator('.dock textarea.sk-textarea').first()
const chips = (page: Page) => page.locator('.dock .file-chips .badge')

async function give(page: Page, kind: 'paste' | 'drop', files: string[]): Promise<void> {
  await page.locator('#e2e-files').setInputFiles(files)
  await page.evaluate((type) => {
    const data = new DataTransfer()
    for (const file of document.querySelector<HTMLInputElement>('#e2e-files')?.files ?? []) data.items.add(file)
    const field = document.querySelector('.dock .composer-box textarea')
    field?.dispatchEvent(
      type === 'paste'
        ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
        : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })
    )
  }, kind)
}

test('a pasted file becomes a chip and a too large one a path in the draft', async () => {
  const { page } = launched
  await composer(page).fill('Look at')
  await give(page, 'paste', [small, archive])
  await expect(composer(page)).toHaveValue(`Look at ${archive}`)
  await expect(chips(page)).toHaveCount(1)
  await expect(chips(page)).toContainText('notes.txt')
})

test('a dropped file over the limit goes into the draft in quotes when its name has a space', async () => {
  const { page } = launched
  await composer(page).fill('')
  await give(page, 'drop', [video])
  await expect(composer(page)).toHaveValue(`"${video}"`)
  await expect(chips(page)).toHaveCount(1)
})

test('a file picked with the paperclip follows the same rule', async () => {
  const { app, page } = launched
  await composer(page).fill('')
  await app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
  }, archive)
  await page.locator('.dock .composer-box').getByRole('button', { name: 'Attach' }).click()
  await page.getByRole('button', { name: 'Files', exact: true }).click()
  await expect(composer(page)).toHaveValue(archive)
  await expect(chips(page)).toHaveCount(1)
})

test('a large file without a path is refused and the draft stays', async () => {
  const { page } = launched
  await composer(page).fill('Look at')
  await page.evaluate((size) => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(size)], 'shot.png', { type: 'image/png' }))
    document
      .querySelector('.dock .composer-box textarea')
      ?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, OVER)
  await expect(page.locator('.toasts')).toContainText('The file is too large (25 MB limit).')
  await expect(composer(page)).toHaveValue('Look at')
  await expect(chips(page)).toHaveCount(1)
})
