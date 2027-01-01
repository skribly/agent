/*
 * Checks of the sidebar (the kit's SidebarRail) in the built app: the rail is compact by default with the panel closed,
 * a section opens its panel to the side by click and by keyboard and Escape returns focus to the rail button, every view
 * of the app is a link in some section and opens, a click on a link closes the floating panel, and below 900 px the rail
 * is gone and the menu button opens the drawer with the same sections. The fold button sits on the panel edge below the
 * draggable title strip at 900, 1280 and 1920 px, clear of the macOS traffic lights and of the title bar, folded and
 * docked; when SIDEBAR_SHOTS names a folder, a screenshot of the window top at each width is saved there.
 * Run: npm run build, then npm run test:e2e -- sidebar
 */

import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { launchApp, settle, type Launched } from './helpers'

const SECTIONS = ['home', 'content', 'insights', 'settings']
const VIEW_LINKS: Record<string, string[]> = {
  content: ['agents', 'tasks', 'pipelines', 'skills', 'code', 'worktrees', 'browser', 'plan', 'documents'],
  insights: ['work', 'audits', 'resources', 'docker'],
  settings: ['claude', 'themes', 'help', 'settings', 'extend']
}

function inOrder<T>(items: readonly T[], step: (item: T) => Promise<void>): Promise<void> {
  return items.reduce<Promise<void>>((done, item) => done.then(() => step(item)), Promise.resolve())
}

let launched: Launched

test.beforeAll(async () => {
  launched = await launchApp()
})

test.afterAll(async () => {
  await launched.close()
})

test('the rail is compact by default, one button or link per section, and the panel is closed', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 1440, height: 900 })
  const root = page.locator('[data-rail="root"]')
  await expect(root).toHaveAttribute('data-docked', 'false')
  await expect(root).toHaveAttribute('data-open', '')
  const bar = await page.locator('[data-rail="bar"]').boundingBox()
  expect(bar?.width).toBe(72)
  await inOrder(SECTIONS, (id) => expect(page.locator(`[data-rail-item="${id}"]`)).toBeVisible())
  await expect(page.locator('[data-rail="panel"]')).toBeHidden()
})

test('every view is a link of a section and opens, and the panel closes after the choice', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 1440, height: 900 })
  await settle(page, 200)
  const steps = Object.entries(VIEW_LINKS).flatMap(([section, views]) => views.map((view) => ({ section, view })))
  await inOrder(steps, async ({ section, view }) => {
    await page.locator(`[data-rail-item="${section}"]`).click()
    const link = page.locator(`[data-rail="panel"] a[href="/${view}"]`)
    await expect(link).toBeVisible()
    await link.click()
    await expect(page.locator(`[data-rail-item="${section}"]`)).toHaveAttribute('data-current', 'true')
    await expect(page.locator('[data-rail="panel"]')).toBeHidden()
  })
  await inOrder(['home'], async (plain) => {
    await page.locator(`[data-rail-item="${plain}"]`).click()
    await expect(page.locator(`[data-rail-item="${plain}"]`)).toHaveAttribute('aria-current', 'page')
  })
})

test('the keyboard opens a panel, moves in it, and Escape returns to the rail button', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 1440, height: 900 })
  const insights = page.locator('[data-rail-item="insights"]')
  await insights.focus()
  await page.keyboard.press('Enter')
  const panel = page.locator('[data-rail="panel"]')
  await expect(panel).toBeVisible()
  await page.keyboard.press('ArrowRight').catch(() => undefined)
  await expect
    .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[data-rail="panel"]'))))
    .toBe(true)
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(insights).toBeFocused()
})

test('below 900 px the rail is hidden and the menu button opens a drawer with the same sections', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 820, height: 800 })
  await expect(page.locator('[data-rail="root"]')).toBeHidden()
  const toggle = page.locator('.nav-toggle')
  await expect(toggle).toBeVisible()
  await toggle.click()
  const drawer = page.locator('[data-rail="drawer"]')
  await expect(drawer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page.locator('[data-rail="root"]')).toBeVisible()
})

test('the top of the rail is the draggable title strip of the desktop variant, and the topbar holds the title content', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 1440, height: 900 })
  const mac = process.platform === 'darwin'
  await expect(page.locator('[data-rail="root"]')).toHaveAttribute('data-desktop', mac ? 'mac' : /windows|linux/)
  const strip = await page.locator('[data-rail="bar"] [data-rail="drag"]').boundingBox()
  expect(strip?.height).toBe(mac ? 52 : 38)
  expect(strip?.y).toBe(0)
  await expect(page.locator('.titlebar .brand')).toBeVisible()
  const bar = await page.locator('[data-rail="bar"]').boundingBox()
  const head = await page.locator('.titlebar').boundingBox()
  expect(head?.x).toBeGreaterThanOrEqual((bar?.x ?? 0) + (bar?.width ?? 0))
})

async function edgeClear(page: Page, anchor: string): Promise<void> {
  const edge = await page.locator('[data-rail="edge"]').boundingBox()
  const strip = await page.locator('[data-rail="bar"] [data-rail="drag"]').boundingBox()
  const head = await page.locator('.titlebar').boundingBox()
  const side = await page.locator(anchor).boundingBox()
  if (!edge || !strip || !head || !side) throw new Error('the rail, its fold button or the title bar is missing')
  expect(edge.y).toBeGreaterThanOrEqual(strip.y + strip.height)
  expect(edge.y).toBeGreaterThanOrEqual(head.y + head.height)
  expect(Math.abs(edge.x + edge.width / 2 - (side.x + side.width))).toBeLessThanOrEqual(1.5)
}

test('the fold button sits on the panel edge below the title strip at 900, 1280 and 1920 px', async () => {
  const { page } = launched
  const shots = process.env.SIDEBAR_SHOTS
  await inOrder([900, 1280, 1920], async (width) => {
    await page.setViewportSize({ width, height: 900 })
    await settle(page, 200)
    const root = page.locator('[data-rail="root"]')
    const edge = page.locator('[data-rail="edge"]')
    await expect(edge).toBeVisible()
    await expect(root).toHaveAttribute('data-docked', 'false')
    await edgeClear(page, '[data-rail="bar"]')
    if (shots) {
      fs.mkdirSync(shots, { recursive: true })
      await page.screenshot({
        path: path.join(shots, `sidebar-${width}.png`),
        clip: { x: 0, y: 0, width, height: 160 }
      })
    }
    await edge.click()
    await expect(root).toHaveAttribute('data-docked', 'true')
    await expect(edge).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('[data-rail="panel"]')).toBeVisible()
    await edgeClear(page, '[data-rail="panel"]')
    await edge.click()
    await expect(root).toHaveAttribute('data-docked', 'false')
    await expect(page.locator('[data-rail="panel"]')).toBeHidden()
  })
  await page.setViewportSize({ width: 1440, height: 900 })
})
