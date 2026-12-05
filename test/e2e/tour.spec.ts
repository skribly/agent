/*
 * End-to-end checks of the first-run tour, on a fresh profile with settings.tourDone false: the first start
 * opens step 1 as a dialog, Tab keeps focus inside it, Enter on the primary button advances, Escape closes it, returns
 * focus outside and saves tourDone, Settings -> Wygląd i przewodnik restarts it, it fits an 800 px wide window, and with
 * reduced motion no cursor is drawn. The interface language is Polish, so the labels are the source strings.
 */

import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openView, QUIET_ENV, QUIET_SETTINGS, root, settle } from './helpers'

interface Session {
  app: ElectronApplication
  page: Page
  close: () => Promise<void>
}

async function launch(tourDone: boolean): Promise<Session> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-e2e-tour-'))
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({ language: 'pl', tourDone, theme: 'light', ...QUIET_SETTINGS })
  )
  const app = await electron.launch({
    args: [path.join(root, 'out/main/index.js'), `--user-data-dir=${dir}`],
    cwd: root,
    env: { ...process.env, ...QUIET_ENV, SKRIBLY_DATA_DIR: dir, ELECTRON_ENABLE_LOGGING: '' }
  })
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1480, height: 920 }).catch(() => undefined)
  await page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
  return {
    app,
    page,
    close: async () => {
      await app.close().catch(() => undefined)
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
}

async function savedTourDone(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const api = (
      window as unknown as { skribly: { invoke: (m: string, a?: unknown) => Promise<{ tourDone?: boolean }> } }
    ).skribly
    return Boolean((await api.invoke('settingsGet')).tourDone)
  })
}

function times(count: number, step: (index: number) => Promise<void>): Promise<void> {
  return Array.from({ length: count }).reduce<Promise<void>>(
    (chain, _, i) => chain.then(() => step(i)),
    Promise.resolve()
  )
}

const insideDialog = (page: Page): Promise<boolean> =>
  page.evaluate(() => Boolean(document.activeElement?.closest('dialog, [role="dialog"]')))

const focusLabel = (page: Page): Promise<string> =>
  page.evaluate(() => document.activeElement?.outerHTML.slice(0, 160) ?? 'none')

const dialog = (page: Page) => page.getByRole('dialog')

async function restartFromSettings(page: Page): Promise<void> {
  await openView(page, 'settings', 600)
  await page
    .getByRole('button', { name: /Wygląd i przewodnik/ })
    .first()
    .click()
  await page.getByRole('button', { name: /Uruchom teraz/ }).click()
}

test('a first start opens step 1, keeps focus, advances, closes and saves', async () => {
  const s = await launch(false)
  try {
    const { page } = s
    await settle(page, 300)
    await expect(dialog(page)).toBeVisible({ timeout: 20_000 })
    await expect(dialog(page).getByRole('heading', { name: 'Wszystko z jednego paska' })).toBeVisible()
    await expect(dialog(page)).toContainText('Krok 1 z')
    expect(await savedTourDone(page)).toBe(false)

    await times(12, async (i) => {
      await page.keyboard.press('Tab')
      expect(await insideDialog(page), `focus left the dialog after Tab ${i + 1}: ${await focusLabel(page)}`).toBe(true)
    })

    await dialog(page).getByRole('button', { name: /Dalej/ }).focus()
    await page.keyboard.press('Enter')
    await expect(dialog(page)).toContainText('Krok 2 z')
    await expect(dialog(page).getByRole('heading', { name: 'Projekt, nad którym pracujesz' })).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
    expect(await insideDialog(page)).toBe(false)
    await expect.poll(() => savedTourDone(page)).toBe(true)
  } finally {
    await s.close()
  }
})

test('the tour restarts from Settings and fits an 800 px wide window', async () => {
  const s = await launch(true)
  try {
    const { page, app } = s
    await settle(page, 300)
    await expect(dialog(page)).toHaveCount(0)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(800, 700))
    await page.setViewportSize({ width: 800, height: 700 }).catch(() => undefined)
    await restartFromSettings(page)
    await expect(dialog(page)).toBeVisible()
    await expect(dialog(page).getByRole('heading', { name: 'Wszystko z jednego paska' })).toBeVisible()
    await times(4, async () => {
      await page.waitForTimeout(600)
      const box = await dialog(page).boundingBox()
      const size = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))
      expect(size.w).toBeLessThanOrEqual(800)
      expect(box, 'dialog has a box').toBeTruthy()
      expect(box?.x).toBeGreaterThanOrEqual(0)
      expect(box?.y).toBeGreaterThanOrEqual(0)
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.w)
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(size.h)
      await page.keyboard.press('ArrowRight')
    })
  } finally {
    await s.close()
  }
})

test('with reduced motion no cursor is drawn', async () => {
  const s = await launch(true)
  try {
    const { page } = s
    await settle(page, 300)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await restartFromSettings(page)
    await expect(dialog(page)).toBeVisible()
    await page.waitForTimeout(1600)
    await expect(page.locator('.tour-cursor')).toHaveCount(0)
    await expect(page.locator('.tour-ripple')).toHaveCount(0)
  } finally {
    await s.close()
  }
})
