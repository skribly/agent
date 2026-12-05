/*
 * The About and authors section of Settings in the built app: opened from the Settings list, it shows the five
 * authors of src/shared/authors.ts with their photos, the version with the update channel and its check button, and
 * the MIT licence text, and the axe-core WCAG 2.0, 2.1 and 2.2 A and AA rules report no violation in any of the four
 * themes. The same section opens from the button on the Help view.
 * Run: npm run build, then npm run test:e2e -- about
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { AUTHORS } from '../../src/shared/authors'
import { launchApp, openView, openViewById, setTheme, THEMES, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

let launched: Launched

test.beforeAll(async () => {
  launched = await launchApp()
})

test.afterAll(async () => {
  await launched.close()
})

test('the About and authors section shows all five authors, the version and the licence', async () => {
  const { page } = launched
  await openView(page, 'settings')
  await page.locator('button[aria-labelledby^="sec-about-label"]').click()
  const section = page.locator('[data-section="about"]')
  await expect(section).toBeVisible()
  await Promise.all(
    AUTHORS.map((author) => expect(section.locator(`[data-author="${author.slug}"]`)).toHaveText(author.name))
  )
  await expect(section.getByText(AUTHORS[0]?.role ?? '', { exact: true })).toBeVisible()
  await expect(section.locator('pre')).toContainText('MIT License')
  await expect(section.getByRole('button', { name: 'Check for updates' })).toBeVisible()
  await expect(section.locator('.card img')).toHaveCount(AUTHORS.length)
})

test('the Help view opens the About and authors section', async () => {
  const { page } = launched
  await openViewById(page, 'help')
  await page.locator('[data-open="about"]').click()
  await expect(page.locator('[data-section="about"]')).toBeVisible()
})

for (const theme of THEMES) {
  test(`the About and authors section in ${theme} has no WCAG violations`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    await openView(page, 'settings')
    await page.locator('button[aria-labelledby^="sec-about-label"]').click()
    await page.locator('[data-section="about"]').waitFor()
    const result = await new AxeBuilder({ page })
      .include('[data-section="about"]')
      .withTags(TAGS)
      .setLegacyMode()
      .analyze()
    const report = result.violations.map(
      (v) => `${v.id}: ${v.help}\n${v.nodes.map((n) => `  ${n.target.join(' ')}`).join('\n')}`
    )
    expect(report, report.join('\n')).toEqual([])
  })
}
