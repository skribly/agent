/*
 * End-to-end check of the Themes view on a narrow window: at 390 px the overview cards (day theme, night theme, text
 * size) and each section of theme cards are the kit's SwipeRow, a region that shows one card at a time with its
 * position, and the next button or a sideways swipe of the row moves to the following card; from 48rem up the same
 * cards are a grid again. The swipe is checked on the night themes, the section with two built-in themes, so it does not
 * depend on the editor themes of the machine. When THEME_SHOTS names a folder, a screenshot of the narrow view is saved there.
 * Run: npm run build, then npm run test:e2e -- themes
 */

import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { launchApp, openViewById, settle, type Launched } from './helpers'

let launched: Launched

test.beforeAll(async () => {
  launched = await launchApp()
})

test.afterAll(async () => {
  await launched.close()
})

test('at 390 px the overview and theme cards swipe one at a time', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 390, height: 844 })
  await settle(page, 200)
  await openViewById(page, 'themes')
  const overview = page.getByRole('region', { name: 'Current themes and text size' })
  await expect(overview).toBeVisible()
  const wrap = overview.locator('..')
  await expect(wrap.getByText('1 of 3')).toBeVisible()
  await wrap.getByRole('button', { name: 'Next card' }).click()
  await expect(wrap.getByText('2 of 3')).toBeVisible()

  const night = page.getByRole('region', { name: 'Themes: Night' })
  await expect(night).toBeVisible()
  const nightWrap = night.locator('..')
  await expect(nightWrap.getByText(/^1 of \d+$/)).toBeVisible()
  const box = await night.boundingBox()
  if (!box) throw new Error('the row of night themes has no box')
  await night.evaluate((row) => row.scrollBy({ left: row.clientWidth, behavior: 'instant' }))
  await expect(nightWrap.getByText(/^2 of \d+$/)).toBeVisible()
  expect(box.width).toBeLessThanOrEqual(390)

  const shots = process.env.THEME_SHOTS
  if (shots) {
    fs.mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: path.join(shots, 'themes-390.png') })
  }
})

test('from 48rem up the cards are a grid again', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 1280, height: 900 })
  await settle(page, 200)
  await openViewById(page, 'themes')
  await expect(page.getByRole('region', { name: 'Current themes and text size' })).toHaveCount(0)
  await expect(page.locator('.theme-card').first()).toBeVisible()
  await page.setViewportSize({ width: 1480, height: 920 })
})
