/*
 * End-to-end check of the command palette in the English interface of the built app: a command is found by the English
 * words on its row and runs from there, and the words of the Polish source text, which nobody sees there, find nothing.
 * Run: npm run build, then npm run test:e2e -- palette-language
 */

import { expect, test } from '@playwright/test'
import { launchApp, type Launched } from './helpers'

let launched: Launched

test.beforeAll(async () => {
  launched = await launchApp()
})

test.afterAll(async () => {
  await launched.close()
})

test('the palette finds a command by the words shown in English and runs it', async () => {
  const { page } = launched
  const open = page.getByRole('button', { name: /^Search or run/ })
  await open.click()
  await page.keyboard.type('hide private data')
  await expect(page.getByRole('menuitem')).toHaveCount(1)
  await expect(page.getByRole('menuitem')).toContainText('Hide private data while the screen is shared')
  await page.keyboard.press('Enter')
  await expect(page.locator('.palette')).toBeHidden()

  await open.click()
  await page.keyboard.type('show private data')
  await expect(page.getByRole('menuitem').first()).toContainText('Show private data')
  await page.keyboard.press('Enter')
  await expect(page.locator('.palette')).toBeHidden()
})

test('the Polish source text finds nothing in the English interface', async () => {
  const { page } = launched
  await page.getByRole('button', { name: /^Search or run/ }).click()
  await page.keyboard.type('ukryj dane prywatne')
  await expect(page.getByRole('menuitem')).toHaveCount(0)
  await page.keyboard.press('Escape')
})
