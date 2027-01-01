/*
 * End-to-end check of the scrollbars of the tab strips, which Windows and Linux draw inside the strip. The strip of the
 * Agents toolbar must not scroll vertically, with one card and with more cards than fit, and with many cards the last
 * one can still be reached by scrolling sideways. The strips of the browser and of the audits follow the same rule, and
 * the menu of a new browser card opens outside its strip. The hints of the Agents toolbar open below it, because above
 * it the window buttons of Windows cover them.
 * Run: npm run build, then npm run test:e2e -- tab-strips
 */

import { expect, test, type Locator } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eachSequential } from '../../src/main/sequential'
import { goTo, launchApp, type Launched } from './helpers'

const MANY = 24
let launched: Launched
let project = ''

const box = (strip: Locator) =>
  strip.evaluate((el) => {
    const style = getComputedStyle(el)
    const borders = Number.parseFloat(style.borderInlineStartWidth) + Number.parseFloat(style.borderInlineEndWidth)
    el.scrollTop = 50
    return {
      vertical: (el as HTMLElement).offsetWidth - el.clientWidth - borders,
      moved: el.scrollTop,
      hidden: el.scrollHeight - el.clientHeight,
      sideways: el.scrollWidth > el.clientWidth
    }
  })

test.beforeAll(async () => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-strips-'))
  launched = await launchApp((dir) => {
    fs.writeFileSync(
      path.join(dir, 'projects.json'),
      JSON.stringify([
        { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
      ])
    )
  })
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('the cards of the Agents toolbar have no vertical scrollbar', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  await page.locator('.ws-side .ws-row').first().click()
  const strip = page.locator('.agents-tabs')
  await expect(strip.locator('.tab')).toHaveCount(1)
  expect(await box(strip)).toEqual({ vertical: 0, moved: 0, hidden: 0, sideways: false })
})

test('with more cards than fit the strip scrolls sideways only', async () => {
  const { page } = launched
  const strip = page.locator('.agents-tabs')
  const add = strip.getByRole('button', { name: 'New tab' })
  const missing = MANY - (await strip.locator('.tab').count())
  await eachSequential(Array.from({ length: missing }), async () => add.click())
  await expect(strip.locator('.tab')).toHaveCount(MANY)
  expect(await box(strip)).toEqual({ vertical: 0, moved: 0, hidden: 0, sideways: true })
  await strip.locator('.tab').last().scrollIntoViewIfNeeded()
  await expect(strip.locator('.tab').last()).toBeInViewport()
})

test('the strips of the browser and of the audits have no vertical scrollbar', async () => {
  const { page } = launched
  await goTo(page, 'browser')
  expect((await box(page.locator('.btabs'))).vertical).toBe(0)
  await goTo(page, 'audits')
  expect((await box(page.locator('.tabs'))).vertical).toBe(0)
})

test('the menu of a new browser card opens whole and opens a card', async () => {
  const { page } = launched
  await goTo(page, 'browser')
  const cards = page.locator('.btabs [role="tab"]')
  const before = await cards.count()
  await page.locator('.btabs').getByRole('button', { name: 'New tab' }).click()
  const items = page.getByRole('menuitem')
  await expect(items.first()).toBeInViewport({ ratio: 1 })
  await expect(items.last()).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(items).toHaveCount(0)
  await page.locator('.btabs').getByRole('button', { name: 'New tab' }).click()
  await items.filter({ hasText: 'localhost' }).click()
  await expect(cards).toHaveCount(before + 1)
})

test('the hints of the Agents toolbar open below it, clear of the window buttons', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  const bar = page.locator('.agents-bar')
  await eachSequential([/^Inbox/, /^History/, /^Herdr/, /^Agent overview/, /^Shortcuts/], async (name) => {
    await bar.getByRole('button', { name }).hover()
    const hint = page.getByRole('tooltip')
    await expect(hint).toBeVisible()
    const button = await bar.getByRole('button', { name }).boundingBox()
    expect((await hint.boundingBox())?.y).toBeGreaterThanOrEqual((button?.y ?? 0) + (button?.height ?? 0))
    await page.mouse.move(700, 600)
    await expect(hint).toHaveCount(0)
  })
})
