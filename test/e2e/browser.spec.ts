/*
 * End-to-end check of the built-in browser in the built app, on a small page served from this computer: Ctrl or
 * Command+F pressed in the page or in the toolbar opens the find bar, the matches are counted, also in a frame, and
 * stepped through both ways, a page that loads anew is searched again, and Escape gives the focus back. The bar passes
 * axe.
 * Run: npm run build, then npm run test:e2e -- browser
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { eachSequential } from '../../src/main/sequential'
import { goTo, launchApp, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const FIRST = `<!doctype html><title>First</title><h1>Orchard list</h1><p>An apple, a pear and an Apple pie.</p>
<div style="height:3000px"></div><p id="last">The last apple</p><iframe srcdoc="<p>A frame without the fruit</p>"></iframe>`
const SECOND =
  '<!doctype html><title>Second</title><p>One apple only.</p><iframe srcdoc="<p>An apple in a frame</p>"></iframe>'

let launched: Launched
let server: http.Server
let address = ''

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(req.url === '/second' ? SECOND : FIRST)
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  launched = await launchApp()
  await goTo(launched.page, 'browser')
})

test.afterAll(async () => {
  await launched.close()
  server.close()
})

async function visit(page: Page, url: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Address' }).fill(url)
  await page.getByRole('textbox', { name: 'Address' }).press('Enter')
  await expect.poll(() => guest(launched.app, 'document.readyState + location.href')).toBe(`complete${url}`)
}

const guest = (app: ElectronApplication, code: string): Promise<unknown> =>
  app.evaluate(
    ({ webContents }, script) =>
      webContents
        .getAllWebContents()
        .find((c) => c.getType() === 'webview')
        ?.executeJavaScript(script),
    code
  )

const pressInPage = (app: ElectronApplication, keyCode: string): Promise<void> =>
  app.evaluate(({ webContents }, key) => {
    const page = webContents.getAllWebContents().find((c) => c.getType() === 'webview')
    page?.focus()
    const modifiers: ('control' | 'meta')[] = [process.platform === 'darwin' ? 'meta' : 'control']
    page?.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers })
    page?.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers })
  }, keyCode)

const openFind = async (app: ElectronApplication, page: Page): Promise<Locator> => {
  await pressInPage(app, 'F')
  const bar = page.getByRole('search', { name: 'Find on this page' })
  await expect(bar.getByRole('textbox')).toBeFocused()
  return bar
}

test('the find bar counts the matches of the page and steps through them both ways', async () => {
  const { app, page } = launched
  await visit(page, `${address}/first`)
  const bar = await openFind(app, page)
  await page.keyboard.type('apple')
  await expect(bar.getByRole('textbox')).toHaveValue('apple')
  const status = bar.getByRole('status')
  await expect(status).toHaveText('1 of 3')
  const step = (key: string, matches: number[]) =>
    eachSequential(matches, async (match) => {
      await page.keyboard.press(key)
      await expect(status).toHaveText(`${match} of 3`)
    })
  await step('Enter', [2, 3])
  await expect.poll(() => guest(app, 'window.scrollY > 1000')).toBe(true)
  await step('Shift+Enter', [2, 1])
  await expect.poll(() => guest(app, 'window.scrollY < 100')).toBe(true)
  await step('Enter', [2, 3, 1])
  await bar.getByRole('button', { name: 'Previous match' }).click()
  await expect(status).toHaveText('3 of 3')
  const result = await new AxeBuilder({ page }).withTags(TAGS).include('.browser-find').setLegacyMode().analyze()
  expect(result.violations.map((v) => v.id)).toEqual([])
  await bar.getByRole('textbox').press('Escape')
})

test('a page that loads anew is searched again, with its frames, and a text that is not there says so', async () => {
  const { app, page } = launched
  await visit(page, `${address}/first`)
  const bar = await openFind(app, page)
  await page.keyboard.type('apple')
  await expect(bar.getByRole('status')).toHaveText('1 of 3')
  await visit(page, `${address}/second`)
  await expect(bar.getByRole('status')).toHaveText('1 of 2')
  await bar.getByRole('textbox').fill('plum')
  await expect(bar.getByRole('status')).toHaveText('No results')
  await expect(bar.getByRole('button', { name: 'Next match' })).toBeDisabled()
  await bar.getByRole('textbox').fill('')
  await expect(bar.getByRole('status')).toHaveText('')
  await bar.getByRole('textbox').press('Escape')
})

test('Escape gives the focus back, the shortcut works from the toolbar, and another tab has no bar', async () => {
  const { app, page } = launched
  await visit(page, `${address}/first`)
  const bar = await openFind(app, page)
  await bar.getByRole('textbox').press('Escape')
  await expect(bar).toHaveCount(0)
  await expect.poll(() => guest(app, 'document.hasFocus()')).toBe(true)

  const field = page.getByRole('textbox', { name: 'Address' })
  await field.focus()
  await page.keyboard.press('ControlOrMeta+f')
  await expect(bar.getByRole('textbox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(field).toBeFocused()

  await page.getByRole('button', { name: 'Find on this page (' }).click()
  await expect(bar.getByRole('textbox')).toBeFocused()
  await page.getByRole('button', { name: 'Duplicate tab' }).click()
  await expect(bar).toHaveCount(0)
  await page.getByRole('tab').first().click()
  await expect(bar).toHaveCount(0)
})

const box = async (of: Locator) => {
  const found = await of.boundingBox()
  if (!found) throw new Error('not on the screen')
  return found
}

const tools = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow, webContents }) => ({
    windows: BrowserWindow.getAllWindows().length,
    docked: webContents.getAllWebContents().filter((c) => c.getURL().startsWith('devtools:')).length
  }))

const toolsShown = (app: ElectronApplication): Promise<boolean | undefined> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.contentView.children.at(-1)?.getVisible())

const treeOfTools = (app: ElectronApplication): Promise<unknown> =>
  app.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .find((c) => c.getURL().startsWith('devtools:'))
      ?.executeJavaScript(
        `(() => { const t = []; const walk = (n) => { if (n.nodeType === 3) t.push(n.data); if (n.nodeName === 'STYLE') return; if (n.shadowRoot) walk(n.shadowRoot); n.childNodes.forEach(walk) }; walk(document.body); return t.join(' ') })()`
      )
  )

test('developer tools stand beside or below the page and leave it in use', async () => {
  const { page, app } = launched
  await visit(page, `${address}/first`)
  const button = page.locator('.browser-bar').getByRole('button', { name: 'Developer tools' })
  const before = (await tools(app)).windows
  const stage = page.locator('.browser-stage')
  const dock = page.locator('.browser-tools')
  const full = await box(stage)

  await button.click()
  await expect.poll(() => tools(app)).toEqual({ windows: before, docked: 1 })
  await expect.poll(() => treeOfTools(app)).toContain('Orchard list')
  const left = await box(stage)
  const right = await box(dock)
  expect(left.width).toBeGreaterThan(full.width * 0.4)
  expect(right.x).toBeGreaterThanOrEqual(left.x + left.width)

  const divider = page.getByRole('separator', { name: 'Resize the developer tools' })
  const line = await box(divider)
  await page.mouse.move(line.x + 3, line.y + 200)
  await page.mouse.down()
  await page.mouse.move(line.x + 153, line.y + 200, { steps: 6 })
  await page.mouse.up()
  const narrower = (await box(dock)).width
  expect(narrower).toBeLessThan(right.width - 100)
  await divider.press('ArrowLeft')
  expect((await box(dock)).width).toBeGreaterThan(narrower)

  await page.keyboard.press('ControlOrMeta+k')
  await expect.poll(() => toolsShown(app)).toBe(false)
  await page.keyboard.press('Escape')
  await expect.poll(() => toolsShown(app)).toBe(true)

  await dock.getByRole('button', { name: 'Show the tools below the page' }).click()
  const above = await box(stage)
  expect(above.width).toBeCloseTo(full.width, 0)
  expect((await box(dock)).y).toBeGreaterThanOrEqual(above.y + above.height)
  expect((await tools(app)).docked).toBe(1)

  await button.click()
  await expect(dock).toBeHidden()
  await expect.poll(() => tools(app)).toEqual({ windows: before, docked: 0 })

  await button.click()
  await expect.poll(() => tools(app)).toEqual({ windows: before, docked: 1 })
  expect((await box(dock)).y).toBeGreaterThanOrEqual(above.y + above.height)
  await dock.getByRole('button', { name: 'Close the developer tools' }).click()
  await expect.poll(async () => (await tools(app)).docked).toBe(0)

  await page.getByRole('button', { name: 'New tab' }).click()
  await page.getByRole('menuitem').first().click()
  await button.click()
  await expect.poll(() => tools(app)).toEqual({ windows: before, docked: 1 })
  await page.getByRole('button', { name: 'Close tab' }).last().click()
  await expect.poll(() => tools(app)).toEqual({ windows: before, docked: 0 })
  await expect(page.locator('.browser-bar')).toBeVisible()
})
