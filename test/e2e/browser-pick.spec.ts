/*
 * End-to-end check of picking an element on a page of the built-in browser in the built app, on a page served from this
 * computer and a seeded project with one saved chat, with a stand-in for the agent, so none needs to be installed. A
 * click picks an element without clicking it on the page, the picture is saved in the project and the composer gets the
 * element with its text; a key in that text becomes a reference. A drag picks a region, the arrows and Enter pick
 * without a pointer, also inside an open shadow root, Escape ends the mode, and axe finds nothing in its row.
 * Run: npm run build, then npm run test:e2e -- browser-pick
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { eachSequential } from '../../src/main/sequential'
import { fakeAgent } from './fake-agent'
import { goTo, launchApp, type Launched } from './helpers'

test.skip(process.platform === 'win32', 'the stand-in agent is a shell script')

const KEY = 'ghp_' + 'a1B2'.repeat(9)
const PAGE = `<!doctype html><title>Shop</title><style>body{margin:0}button,p,form,#box{position:absolute;margin:0;left:20px}
</style><button class="buy big" style="top:20px;width:160px;height:40px" onclick="window.clicked=true">Buy now</button>
<form style="top:80px;width:200px;height:60px"><input name="id" value="typed by me"><label>Name</label></form>
<p style="top:160px;width:300px;height:40px">Key ${KEY} here</p>
<div id="box" style="top:220px;width:200px;height:60px"></div>
<script>document.getElementById('box').attachShadow({mode:'open'}).innerHTML='<b>First</b> <i title="Second one">Second</i>'</script>`

const agent = fakeAgent()
let launched: Launched
let server: http.Server
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-pick-'))
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  const chat = { id: 'c1', agent: 'claude', cwd: project, projectId: 'p1', title: 'Shop', dock: true }
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([{ ...chat, allowEdits: true, busy: false, messages: [] }])
  )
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

test.beforeAll(async () => {
  server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(PAGE)
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  launched = await launchApp(seed, agent.env)
  const { app, page } = launched
  await agent.ready(page)
  await goTo(page, 'browser')
  await page.getByRole('textbox', { name: 'Address' }).fill(url)
  await page.getByRole('textbox', { name: 'Address' }).press('Enter')
  await expect.poll(() => guest(app, 'document.readyState + location.href')).toBe(`complete${url}`)
})

test.afterAll(async () => {
  await launched.close()
  server.close()
  agent.remove()
  fs.rmSync(project, { recursive: true, force: true })
})

const composer = (page: Page) => page.locator('.dock textarea')
const layer = (page: Page) => page.locator('.browser-pick-layer')
const row = (page: Page) => page.getByRole('toolbar', { name: 'Picking on the page' })
const status = (page: Page) => row(page).getByRole('status')

async function startPicking(page: Page): Promise<void> {
  if (await layer(page).isVisible()) return
  await page.getByRole('button', { name: 'Pick an element on the page' }).first().click()
  await expect(layer(page)).toBeFocused()
}

async function attach(page: Page): Promise<string> {
  const dialog = page.getByRole('dialog', { name: 'Mark and attach to the chat' })
  await expect(dialog.locator('canvas')).toBeVisible()
  await dialog.getByRole('button', { name: 'Save marks' }).click()
  await expect(dialog).toBeHidden()
  await expect(layer(page)).toBeHidden()
  await expect(composer(page)).toBeFocused()
  const text = await composer(page).inputValue()
  await composer(page).fill('')
  return text
}

const pictureIn = (text: string): Buffer => fs.readFileSync(/- Picture: `([^`]+)`/.exec(text)?.[1] ?? '')

test('a click picks an element without clicking it and puts it with its picture into the composer', async () => {
  const { app, page } = launched
  await startPicking(page)
  await layer(page).hover({ position: { x: 60, y: 40 } })
  await expect(status(page)).toHaveText('button · Buy now · 160 × 40 px · button.buy.big')
  const result = await new AxeBuilder({ page })
    .include('.browser-pick')
    .include('.browser-pick-layer')
    .setLegacyMode()
    .analyze()
  expect(result.violations.map((v) => v.id)).toEqual([])
  await layer(page).click({ position: { x: 60, y: 40 } })
  const text = await attach(page)
  expect(text).toContain('- Element: `button.buy.big`, 160 × 40 px at 20, 20\n')
  expect(text).toContain('```\nBuy now\n```')
  const picture = pictureIn(text)
  expect(picture.subarray(1, 4).toString()).toBe('PNG')
  expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([192, 72])
  expect(fs.readdirSync(path.join(project, '.skribly', 'shots'))).toHaveLength(1)
  expect(await guest(app, 'String(window.clicked)')).toBe('undefined')
})

test('a key in the text of the page becomes a reference, and a typed value stays on the page', async () => {
  const { page } = launched
  await startPicking(page)
  await layer(page).click({ position: { x: 100, y: 170 } })
  const text = await attach(page)
  expect(text).toContain('Key $VAULT_')
  expect(text).not.toContain(KEY)
  await startPicking(page)
  await layer(page).click({ position: { x: 195, y: 135 } })
  const form = await attach(page)
  expect(form).toContain('- Element: `form`')
  expect(form).not.toContain('typed by me')
})

test('a drag picks a region', async () => {
  const { page } = launched
  await startPicking(page)
  const at = await layer(page).boundingBox()
  if (!at) throw new Error('no layer')
  await page.mouse.move(at.x + 30, at.y + 30)
  await page.mouse.down()
  await page.mouse.move(at.x + 80, at.y + 40)
  await page.mouse.move(at.x + 130, at.y + 50)
  await page.mouse.up()
  const text = await attach(page)
  expect(text).toContain('- Region: 100 × 20 px at 30, 30, inside `button.buy.big`\n')
  expect(text).not.toContain('- Text:')
  expect(pictureIn(text).readUInt32BE(16)).toBe(100)
})

test('the arrows and Enter pick without a pointer, also in a shadow root, and Escape ends the mode', async () => {
  const { page } = launched
  await page.mouse.move(0, 0)
  await startPicking(page)
  const steps: [string, string][] = [
    ['ArrowDown', 'button · Buy now'],
    ['ArrowUp', 'body'],
    ['ArrowDown', 'button · Buy now'],
    ['ArrowRight', 'form'],
    ['ArrowRight', 'p · Key'],
    ['ArrowRight', 'div · First'],
    ['ArrowDown', 'b · First'],
    ['ArrowRight', 'i · Second one'],
    ['ArrowUp', 'div · First'],
    ['ArrowDown', 'b · First'],
    ['ArrowRight', 'i · Second one']
  ]
  await eachSequential(steps, async ([key, said]) => {
    await page.keyboard.press(key)
    await expect(status(page)).toHaveText(new RegExp(`^${said}`))
  })
  await page.keyboard.press('Enter')
  expect(await attach(page)).toContain('- Element: `#box >>> i`')

  await startPicking(page)
  await page.keyboard.press('Escape')
  await expect(layer(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Pick an element on the page' })).toBeFocused()
})
