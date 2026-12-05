/*
 * End-to-end check of the card collections on a narrow window: at 390 px the Home statistics, the resource summary, the
 * Claude links of the design tab and the authors are the kit's SwipeRow, a region that shows one card at a time with
 * its position and a next button; from 48rem up the same cards are a grid again with no region around them.
 * Run: npm run build, then npm run test:e2e -- card-swipe
 */

import { expect, test } from '@playwright/test'
import { launchApp, openView, settle, type Launched } from './helpers'

let launched: Launched

test.beforeAll(async () => {
  launched = await launchApp()
})

test.afterAll(async () => {
  await launched.close()
})

test('at 390 px the Home statistics swipe one card at a time', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 390, height: 844 })
  await settle(page, 200)
  await openView(page, 'home')
  const stats = page.getByRole('region', { name: 'Statistics' })
  await expect(stats).toBeVisible()
  const wrap = stats.locator('..')
  await expect(wrap.getByText(/^1 of [45]$/)).toBeVisible()
  await wrap.getByRole('button', { name: 'Next card' }).click()
  await expect(wrap.getByText(/^2 of [45]$/)).toBeVisible()
  expect((await stats.boundingBox())?.width ?? 0).toBeLessThanOrEqual(390)
})

test('at 390 px the resource summary and the Claude links swipe', async () => {
  const { page } = launched
  await openView(page, 'usage')
  const summary = page.getByRole('region', { name: 'Resources' })
  await expect(summary).toBeVisible()
  await expect(summary.locator('..').getByText(/^1 of \d+$/)).toBeVisible()

  await openView(page, 'extensions')
  await page.getByRole('radio', { name: 'Claude Design' }).click()
  const links = page.getByRole('region', { name: 'Claude in Skribly' })
  await expect(links).toBeVisible()
  const wrap = links.locator('..')
  await expect(wrap.getByText(/^1 of \d+$/)).toBeVisible()
  await wrap.getByRole('button', { name: 'Next card' }).click()
  await expect(wrap.getByText(/^2 of \d+$/)).toBeVisible()
})

test('at 390 px the authors swipe one card at a time', async () => {
  const { page } = launched
  await openView(page, 'settings')
  await page.locator('button[aria-labelledby^="sec-about-label"]').click()
  const authors = page.getByRole('region', { name: 'Authors' })
  await expect(authors).toBeVisible()
  const wrap = authors.locator('..')
  await expect(wrap.getByText('1 of 5')).toBeVisible()
  await wrap.getByRole('button', { name: 'Next card' }).click()
  await expect(wrap.getByText('2 of 5')).toBeVisible()
})

test('from 48rem up the cards are a grid again', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 1280, height: 900 })
  await settle(page, 200)
  await openView(page, 'home')
  await expect(page.getByRole('region', { name: 'Statistics' })).toHaveCount(0)
  await expect(page.locator('[data-tour="home-stats"] .card').first()).toBeVisible()
  await page.setViewportSize({ width: 1480, height: 920 })
})
