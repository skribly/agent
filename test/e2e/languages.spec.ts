/*
 * End-to-end check of the interface languages in the built app (npm run build, then npm run test:e2e -- languages).
 * The title bar select switches to German at once, without a restart, and the main process stores the choice; the app
 * started again on the same data folder comes back in German. Arabic sets dir="rtl" and mirrors the layout, the native
 * application menu lists the installed languages, and Settings, "Translate the Agent", lists them with their
 * completeness. With SKRIBLY_SHOTS=<folder> the test also saves screenshots of the select and of the app in German,
 * Japanese and Arabic, light and dark, there; without it nothing is written outside the temporary data folder.
 */

import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { QUIET_ENV, QUIET_SETTINGS, quitApp, root, setTheme, settle } from './helpers'

const shots = process.env.SKRIBLY_SHOTS
const de = JSON.parse(fs.readFileSync(path.join(root, 'src/renderer/src/i18n/locales/de.json'), 'utf8')) as Record<
  string,
  string
>
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-e2e-lang-'))
fs.writeFileSync(
  path.join(dir, 'settings.json'),
  JSON.stringify({ language: 'en', tourDone: true, theme: 'light', ...QUIET_SETTINGS })
)

async function start(): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: [path.join(root, 'out/main/index.js'), `--user-data-dir=${dir}`],
    cwd: root,
    env: { ...process.env, ...QUIET_ENV, SKRIBLY_DATA_DIR: dir, ELECTRON_ENABLE_LOGGING: '' }
  })
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1480, height: 920 }).catch(() => undefined)
  await page.waitForSelector('.lang-select-toolbar .lang-trigger')
  await settle(page)
  return { app, page }
}

const shot = async (page: Page, name: string): Promise<void> => {
  if (!shots) return
  fs.mkdirSync(shots, { recursive: true })
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(shots, `${name}.png`) })
}

const pick = async (page: Page, query: string): Promise<void> => {
  await page.locator('.lang-select-toolbar .lang-trigger').click()
  await page.locator('.lang-popover').waitFor()
  await page.keyboard.type(query)
  await page.keyboard.press('Enter')
  await page.locator('.lang-popover').waitFor({ state: 'detached' })
  await page.waitForTimeout(800)
}

const stored = (page: Page): Promise<string> =>
  page.evaluate(
    async () =>
      (
        (await (window as unknown as { skribly: { invoke: (m: string) => Promise<unknown> } }).skribly.invoke(
          'settingsGet'
        )) as { language: string }
      ).language
  )

test.afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

test('the title bar select switches at once, the choice survives a restart, Arabic mirrors the layout', async () => {
  const first = await start()
  try {
    const { page } = first
    await expect(page.locator('.lang-select-toolbar .lang-trigger')).toContainText('English')
    await page.locator('.lang-select-toolbar .lang-trigger').click()
    await expect(page.locator('.lang-section-head')).toHaveCount(2)
    await shot(page, 'switch-open-light')
    await page.keyboard.press('Escape')

    await pick(page, 'Deutsch')
    await expect(page.locator('html')).toHaveAttribute('lang', 'de')
    await expect(page.locator('.search-trigger')).toContainText(de['Szukaj albo uruchom…'])
    expect(await stored(page)).toBe('de')
    const menu = await first.app.evaluate(({ Menu }) =>
      (Menu.getApplicationMenu()?.items ?? []).flatMap((i) => i.submenu?.items.map((s) => s.label) ?? [])
    )
    expect(menu).toEqual(expect.arrayContaining(['Deutsch', '日本語', 'العربية', 'Čeština']))
    await shot(page, 'app-de-light')
  } finally {
    await quitApp(first.app)
  }

  const second = await start()
  try {
    const { page } = second
    await expect(page.locator('html')).toHaveAttribute('lang', 'de')
    await expect(page.locator('.lang-select-toolbar .lang-trigger')).toContainText('Deutsch')

    await pick(page, '日本')
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
    await shot(page, 'app-ja-light')

    await pick(page, 'arab')
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    const bar = await page.locator('[data-rail="bar"]').boundingBox()
    const actions = await page.locator('.title-actions').boundingBox()
    expect(bar && bar.x).toBeGreaterThan(1480 / 2)
    expect(actions && actions.x).toBeLessThan(1480 / 2)
    await shot(page, 'app-ar-light')

    if (shots) {
      await setTheme(page, 'dark')
      await shot(page, 'app-ar-dark')
      await pick(page, '日本')
      await shot(page, 'app-ja-dark')
      await pick(page, 'Deutsch')
      await shot(page, 'app-de-dark')
      await page.locator('.lang-select-toolbar .lang-trigger').click()
      await shot(page, 'switch-open-dark')
      await page.keyboard.press('Escape')
      await setTheme(page, 'light')
    }

    await pick(page, 'English')
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
    await page.locator('.lang-select-toolbar .lang-trigger').click()
    await page.locator('.lang-footer').click()
    await expect(page.locator('.translate-lang')).toHaveCount(10)
    await shot(page, 'settings-translate-light')
    if (shots) {
      await setTheme(page, 'dark')
      await shot(page, 'settings-translate-dark')
    }
  } finally {
    await quitApp(second.app)
  }
})
