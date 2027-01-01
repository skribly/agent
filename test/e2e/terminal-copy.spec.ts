/*
 * Copies and pastes in a real terminal session with the keys of Windows and Linux: Ctrl+C with selected text copies it
 * and leaves the program running, Ctrl+C with nothing selected stops the program, Ctrl+Shift+V pastes, and a right
 * click offers Copy for the selection. On macOS the same keys belong to the program and Cmd+C comes from the menu, so
 * there only the right click is checked.
 */
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, type Launched } from './helpers'

const MAC = process.platform === 'darwin'

let launched: Launched
let folder = ''
let id = ''

const clip = () => launched.app.evaluate(({ clipboard }) => clipboard.readText())
const setClip = (text: string) => launched.app.evaluate(({ clipboard }, value) => clipboard.writeText(value), text)

const output = (page: Page) =>
  page.evaluate(async (term) => {
    const parts = (await window.skribly?.invoke('termBuffer', term)) as Array<{ data?: string }>
    return JSON.stringify(parts)
  }, id)

const say = (page: Page, data: string) =>
  page.evaluate(([term, text]) => window.skribly?.invoke('termWrite', term, text), [id, data])

async function select(page: Page, word: string): Promise<void> {
  const line = page.locator('.xterm-rows > div', { hasText: word }).last()
  await expect(line).toBeVisible()
  const at = await line.boundingBox()
  if (!at) throw new Error('not on the screen')
  await page.mouse.dblclick(at.x + 20, at.y + at.height / 2)
}

test.beforeAll(async () => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-copy-')))
  launched = await launchApp((dir) =>
    fs.writeFileSync(
      path.join(dir, 'projects.json'),
      JSON.stringify([
        { id: 'p1', name: 'demo', path: folder, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
      ])
    )
  )
  const { page } = launched
  const made = await page.evaluate(
    (cwd) => window.skribly?.invoke('termCreate', { kind: 'shell', cwd, projectId: 'p1', cols: 80, rows: 24 }),
    folder
  )
  id = (made as { id: string }).id
  await goTo(page, 'agents')
  await page
    .locator('.ws-side .ag-row')
    .first()
    .click({ position: { x: 40, y: 8 } })
  await expect(page.locator('.xterm')).toBeVisible()
  await page.waitForTimeout(1500)
  await say(page, 'echo copyword\r')
  await expect(page.locator('.xterm-rows > div', { hasText: /^copyword/ })).toBeVisible()
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
})

test('a right click on selected text offers to copy it', async () => {
  const { page, app } = launched
  await setClip('')
  await select(page, 'copyword')
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate.bind(Menu)
    Menu.buildFromTemplate = (items) => {
      const menu = build(items)
      menu.popup = () => Object.assign(globalThis, { shownMenu: menu.items.map((i) => i.role) })
      return menu
    }
  })
  const line = await page
    .locator('.xterm-rows > div', { hasText: /^copyword/ })
    .last()
    .boundingBox()
  if (!line) throw new Error('not on the screen')
  await page.mouse.click(line.x + 20, line.y + 6, { button: 'right' })
  await expect
    .poll(() => app.evaluate(() => (globalThis as { shownMenu?: string[] }).shownMenu))
    .toEqual(['cut', 'copy', 'paste', null, 'selectall'])
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.copy())
  await expect.poll(clip).toBe('copyword')
})

test('the keys copy, paste and still stop a program', async () => {
  test.skip(MAC, 'Ctrl+C and Ctrl+V belong to the program on macOS')
  const { page } = launched
  await setClip('')
  await select(page, 'copyword')
  await page.keyboard.press('Control+c')
  await expect.poll(clip).toBe('copyword')

  await setClip('echo pasted-text')
  await page.keyboard.press(process.platform === 'win32' ? 'Control+v' : 'Control+Shift+v')
  const pasted = page.locator('.xterm-rows > div', { hasText: 'echo pasted-text' })
  await expect(pasted).toHaveCount(1)
  await expect(pasted).not.toHaveText(/pasted-text.*pasted-text/)
  await page.keyboard.press('Enter')

  fs.writeFileSync(path.join(folder, 'wait.js'), "console.log('is' + '-running'); setInterval(() => 1, 1000)")
  await say(page, 'node wait.js\r')
  await expect.poll(() => output(page)).toContain('is-running')
  await page.keyboard.press('Control+c')
  await page.waitForTimeout(500)
  await say(page, 'echo stopped\r')
  await expect(page.locator('.xterm-rows > div', { hasText: /^stopped/ })).toBeVisible()
})
