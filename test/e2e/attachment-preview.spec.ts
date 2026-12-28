/*
 * End-to-end check of the preview of attached files, in the agent panel of the built app with files on the disk and no
 * agent. The chips of a sent message open highlighted JSON, rendered Markdown, a CSV table, a sound that plays under the
 * Content-Security-Policy of the app, the list of a ZIP archive, an image, a PDF for the system's reader, a file with no
 * preview and one that is gone; each preview passes axe. A chip in a draft opens the same preview, closes with Escape
 * and gives the focus back.
 * Run: npm run build, then npm run test:e2e -- attachment-preview
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, type Launched } from './helpers'

let launched: Launched
let folder = ''

const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function silence(seconds: number): Buffer {
  const rate = 8000
  const data = Buffer.alloc(rate * seconds, 128)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate, 28)
  head.writeUInt16LE(1, 32)
  head.writeUInt16LE(8, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

const FILES: Record<string, string | Uint8Array> = {
  'data.json': '{\n  "name": "demo"\n}\n',
  'notes.md': '# A heading\n\nSome **bold** text.\n',
  'people.csv': 'name;city\n"Nowak; Jan";Kraków\nEwa;Łódź\n',
  'long.csv': ['row,value', ...Array.from({ length: 620 }, (_, i) => `${i + 1},x`)].join('\n'),
  'sound file.wav': silence(2),
  'pack.zip': zipSync({ 'docs/a.txt': strToU8('hello'), 'b.json': strToU8('{}') }),
  'dot.png': Buffer.from(PIXEL, 'base64'),
  'paper.pdf': '%PDF-1.7\n',
  'app.bin': new Uint8Array([1, 0, 2, 0])
}

const seed = (dir: string): void => {
  folder = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-preview-'))
  for (const [name, content] of Object.entries(FILES)) fs.writeFileSync(path.join(folder, name), content)
  const files = [...Object.keys(FILES), 'gone.txt'].map((name) => path.join(folder, name))
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: folder, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([
      {
        id: 'chat-preview',
        agent: 'claude',
        cwd: folder,
        projectId: 'p1',
        title: 'Preview',
        allowEdits: false,
        busy: false,
        dock: true,
        messages: [
          { role: 'user', text: `Read these\n\n${files.map((f) => `📎 ${path.basename(f)}`).join('\n')}`, files },
          { role: 'agent', text: 'Done.' }
        ]
      }
    ])
  )
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await page.locator('.dock .bubble.user').waitFor({ state: 'visible' })
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(folder, { recursive: true, force: true })
})

const chip = (page: Page, name: string, where = '.dock .bubble.user') =>
  page.locator(where).getByRole('button', { name: `Preview of the file ${name}` })
const dialog = (page: Page) => page.getByRole('dialog')

const violations = async (page: Page): Promise<string[]> => {
  const found = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  return found.violations.map((v) => v.id)
}

const preview = async (name: string, check: (page: Page) => Promise<void>): Promise<void> => {
  const { page } = launched
  await chip(page, name).click()
  await expect(dialog(page)).toContainText(name)
  await check(page)
  expect(await violations(page)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()
  await expect(chip(page, name)).toBeFocused()
}

test('a sent message shows chips in place of the lines that name its files', async () => {
  const bubble = launched.page.locator('.dock .bubble.user')
  await expect(bubble).toContainText('Read these')
  await expect(bubble).not.toContainText('📎')
  await expect(bubble.locator('.file-chips .badge')).toHaveCount(Object.keys(FILES).length + 1)
})

test('JSON is highlighted, Markdown is rendered and CSV is a table', async () => {
  await preview('data.json', async (page) => {
    await expect(dialog(page).locator('.view-lines')).toContainText('"name"')
    await expect.poll(() => dialog(page).locator('.view-lines span[class^="mtk"]').count()).toBeGreaterThan(2)
    await dialog(page).locator('.view-lines').click()
    await page.keyboard.press('Tab')
    await expect(dialog(page).getByRole('button', { name: 'Close' })).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(dialog(page).locator('.monaco-editor.focused, .monaco-editor .focused')).not.toHaveCount(0)
  })
  await preview('notes.md', async (page) => {
    await expect(dialog(page).getByRole('heading', { name: 'A heading' })).toBeVisible()
    await expect(dialog(page).locator('strong')).toHaveText('bold')
  })
  await preview('people.csv', async (page) => {
    await expect(dialog(page).getByRole('columnheader')).toHaveText(['name', 'city'])
    await expect(dialog(page).getByRole('cell')).toHaveText(['Nowak; Jan', 'Kraków', 'Ewa', 'Łódź'])
  })
})

test('a long table shows its first rows and scrolls from the keyboard', async () => {
  await preview('long.csv', async (page) => {
    await expect(dialog(page)).toContainText('The preview shows the first rows: 500 of 620.')
    const table = dialog(page).getByRole('region', { name: 'Table' })
    await expect(table.getByRole('row')).toHaveCount(501)
    await page.keyboard.press('Tab')
    await expect(dialog(page).getByRole('button', { name: 'Close' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(table).toBeFocused()
    await page.keyboard.press('PageDown')
    await expect.poll(() => table.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  })
})

test('a sound plays and an image is shown', async () => {
  await preview('sound file.wav', async (page) => {
    const audio = dialog(page).locator('audio')
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.duration)).toBeCloseTo(2, 1)
    await audio.evaluate((el: HTMLAudioElement) => {
      el.muted = true
      return el.play()
    })
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(0)
  })
  await preview('dot.png', async (page) => {
    const image = dialog(page).getByRole('img', { name: 'dot.png' })
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1)
  })
})

test('a ZIP archive lists its files', async () => {
  await preview('pack.zip', async (page) => {
    await expect(dialog(page)).toContainText('Files in the archive: 2. Size when unpacked: 7 B.')
    await expect(dialog(page).getByRole('cell')).toHaveText(['docs/a.txt', '5 B', 'b.json', '2 B'])
  })
})

test('a PDF opens in the system reader', async () => {
  await launched.app.evaluate(({ shell }) => {
    shell.openPath = async (file) => {
      ;(globalThis as Record<string, unknown>).opened = file
      return ''
    }
  })
  await preview('paper.pdf', async (page) => {
    await dialog(page).getByRole('button', { name: 'Open PDF' }).click()
    await expect
      .poll(() => launched.app.evaluate(() => (globalThis as Record<string, unknown>).opened))
      .toBe(path.join(folder, 'paper.pdf'))
  })
})

test('a binary file and a file that is gone say so', async () => {
  await preview('app.bin', async (page) => {
    await expect(dialog(page)).toContainText('This file has no preview')
    await expect(dialog(page).getByRole('button', { name: 'Show in folder' })).toBeVisible()
  })
  await preview('gone.txt', async (page) => {
    await expect(dialog(page)).toContainText('This file is no longer there')
  })
})

test('a chip in a draft opens the preview and can still be removed', async () => {
  const { app, page } = launched
  await app.evaluate(
    ({ dialog: system }, picked) => {
      system.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
    },
    path.join(folder, 'notes.md')
  )
  const box = '.dock .composer-box'
  await page.locator(box).getByRole('button', { name: 'Attach' }).click()
  await page.getByRole('button', { name: 'Files', exact: true }).click()
  await chip(page, 'notes.md', box).focus()
  await page.keyboard.press('Enter')
  await expect(dialog(page).getByRole('heading', { name: 'A heading' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator(box).getByRole('button', { name: 'Delete notes.md' }).click()
  await expect(chip(page, 'notes.md', box)).toHaveCount(0)
})
