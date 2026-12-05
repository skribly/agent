/*
 * End-to-end check of the title bar language select in a packaged build, not the out/ folder of npm run build:
 * SKRIBLY_APP=<executable> npm run test:e2e -- packaged-language, for example
 * SKRIBLY_APP="release/mac-arm64/Skribly Agent.app/Contents/MacOS/Skribly Agent". Without SKRIBLY_APP it takes the
 * unpacked app of this system and architecture from release/ (npx electron-builder --dir), the same place
 * scripts/release-smoke.mjs looks, and it is skipped when there is none.
 *
 * The packaged app's fuses switch off the Node inspector that Playwright's Electron launcher needs, so the app is
 * started as a person would start it, on a fresh data folder whose settings open the app's own DevTools Protocol port
 * (Settings → Browser for agents), and Playwright connects to that port. Every view of the sidebar is opened at window
 * widths from the smallest the window allows (640 px) to 1920 px; at each the select is visible, inside the window,
 * clear of the window buttons that Windows and Linux draw over the title bar, not covered by anything, and it opens
 * its list.
 */

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { goTo, QUIET_ENV, QUIET_SETTINGS, root, SECTION_OF, settle } from './helpers'

const WIDTHS = [640, 700, 760, 899, 900, 1280, 1920]
const OVERLAY = process.platform === 'darwin' ? 0 : 140

function packaged(): string {
  if (process.env.SKRIBLY_APP) return path.resolve(root, process.env.SKRIBLY_APP)
  const release = path.join(root, 'release')
  if (process.platform === 'darwin') {
    const dir = process.arch === 'arm64' ? 'mac-arm64' : 'mac'
    return path.join(release, dir, 'Skribly Agent.app', 'Contents', 'MacOS', 'Skribly Agent')
  }
  if (process.platform === 'win32') {
    const dir = process.arch === 'arm64' ? 'win-arm64-unpacked' : 'win-unpacked'
    return path.join(release, dir, 'Skribly Agent.exe')
  }
  return path.join(release, 'linux-unpacked', 'skribly-agent')
}

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => resolve(typeof address === 'object' && address ? address.port : 0))
    })
  })

async function connect(port: number, until: number): Promise<Browser> {
  try {
    return await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  } catch (error) {
    if (Date.now() > until) throw error
    await new Promise((r) => setTimeout(r, 500))
    return connect(port, until)
  }
}

async function appWindow(browser: Browser, until: number): Promise<Page> {
  const found = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().startsWith('file:') && p.url().includes('renderer/index.html'))
  if (found) return found
  if (Date.now() > until) throw new Error('the app window did not appear')
  await new Promise((r) => setTimeout(r, 500))
  return appWindow(browser, until)
}

const executable = packaged()
const views = Object.keys(SECTION_OF)

let child: ChildProcess | undefined
let browser: Browser | undefined
let page: Page
let dir: string

test.skip(!fs.existsSync(executable), `no packaged app at ${executable}: build one or set SKRIBLY_APP`)

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-e2e-packaged-'))
  const port = await freePort()
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({
      language: 'en',
      tourDone: true,
      theme: 'light',
      ...QUIET_SETTINGS,
      shareBrowserWithAgents: true,
      cdpPort: port
    })
  )
  const env: NodeJS.ProcessEnv = { ...process.env, ...QUIET_ENV, SKRIBLY_DATA_DIR: dir }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  child = spawn(executable, [`--user-data-dir=${dir}`], { env, stdio: 'ignore' })
  const until = Date.now() + 60_000
  browser = await connect(port, until)
  page = await appWindow(browser, until)
  await page.waitForSelector('.lang-select-toolbar .lang-trigger')
  await settle(page)
})

test.afterAll(async () => {
  await browser?.close().catch(() => undefined)
  const running = child && child.exitCode === null && child.signalCode === null ? child : undefined
  if (running) {
    const exited = new Promise((resolve) => running.once('exit', resolve))
    running.kill()
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))])
  }
  if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

const trigger = (p: Page) => p.locator('.titlebar .lang-select-toolbar .lang-trigger')

async function problem(view: string, width: number): Promise<string | undefined> {
  const select = trigger(page)
  if (!(await select.isVisible())) return `${view} at ${width} px: not visible`
  const box = await select.boundingBox()
  if (!box) return `${view} at ${width} px: no box`
  if (box.x < 0 || box.x + box.width > width - OVERLAY) return `${view} at ${width} px: outside the title bar`
  const onTop = await select.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return Boolean(hit && el.contains(hit))
  })
  return onTop ? undefined : `${view} at ${width} px: covered`
}

for (const width of WIDTHS) {
  test(`the language select is reachable on every view at ${width} px`, async () => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width, height: 820 })
    await settle(page, 300)
    const problems = await views.reduce<Promise<string[]>>(async (done, view) => {
      const list = await done
      await goTo(page, view)
      await page.keyboard.press('Escape')
      const found = await problem(view, width)
      return found ? [...list, found] : list
    }, Promise.resolve([]))
    expect(problems).toEqual([])
    await trigger(page).click()
    await expect(page.locator('.lang-popover')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.lang-popover')).toBeHidden()
  })
}
