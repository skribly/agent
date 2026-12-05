#!/usr/bin/env node
/*
 * Browser check of the interface languages in the demo mode (the renderer on the data of src/renderer/src/lib/mock.ts).
 *
 *   node scripts/check-languages.mjs                  run the checks, exit code 1 on a failure
 *   node scripts/check-languages.mjs --shots <dir>    also save screenshots there (light and dark)
 *
 * It proves what a unit test cannot: the title bar select opens, searches and switches the language at once, without
 * a reload, and the choice is still there after a reload; "System" follows the browser's language (the operating
 * system's in the app); Arabic sets dir="rtl" and the layout mirrors (the sidebar rail moves to the right edge, the
 * title bar actions to the left) on every main screen; Settings, "Translate the Agent", lists the languages with their
 * completeness. Needs Playwright's Chromium (npx playwright install chromium). The demo server and the browser are
 * stopped at the end.
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { openView, startDemo } from './demo.mjs'

const args = process.argv.slice(2)
const shotsAt = args.indexOf('--shots')
const shots = shotsAt >= 0 ? path.resolve(args[shotsAt + 1]) : undefined
if (shots) fs.mkdirSync(shots, { recursive: true })

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  process.stdout.write(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}\n`)
}
const de = JSON.parse(fs.readFileSync(new URL('../src/renderer/src/i18n/locales/de.json', import.meta.url), 'utf8'))

const { server, url } = await startDemo(5237)
const browser = await chromium.launch()

async function newPage({ scheme = 'light', locale = 'pl-PL', language = 'pl' } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, locale })
  await context.addInitScript(
    ([value]) => {
      try {
        if (sessionStorage.getItem('skribly.demo.seeded')) return
        sessionStorage.setItem('skribly.demo.seeded', '1')
        localStorage.setItem('skribly.demo.settings', JSON.stringify(value))
      } catch {}
    },
    [{ language, tourDone: true }]
  )
  const page = await context.newPage()
  await page.goto(url)
  await page.waitForSelector('.lang-select-toolbar .lang-trigger', { timeout: 30_000 })
  await page.waitForTimeout(800)
  return { context, page }
}

const shot = async (page, name) => {
  if (!shots) return
  await page.mouse.move(1439, 899)
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(shots, `${name}.png`) })
}

const trigger = (page) => page.locator('.lang-select-toolbar .lang-trigger')
const choose = async (page, query) => {
  await trigger(page).click()
  await page.waitForSelector('.lang-popover')
  await page.keyboard.type(query)
  await page.waitForTimeout(200)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1200)
}
const htmlAttr = (page, name) => page.evaluate((n) => document.documentElement.getAttribute(n), name)

const inTurn = (items, run) => items.reduce((done, item) => done.then(() => run(item)), Promise.resolve())

async function runScheme(scheme) {
  {
    const { context, page } = await newPage({ scheme })

    await trigger(page).click()
    await page.waitForSelector('.lang-popover')
    const heads = await page.locator('.lang-section-head').allInnerTexts()
    const focused = await page.evaluate(() => document.activeElement?.classList.contains('lang-search-input'))
    const optionHeight = await page
      .locator('.lang-option')
      .first()
      .evaluate((el) => el.getBoundingClientRect().height)
    if (scheme === 'light') {
      check('the select lists Installed and More languages', heads.length === 2, heads.join(' / '))
      check('the search field has the focus when the list opens', !!focused)
      check('options are at least 44 px high', optionHeight >= 44, `${optionHeight} px`)
      const machine = await page.locator('.lang-option:has(.lang-badge)').count()
      check('machine translated languages are marked', machine > 20, `${machine} marked`)
    }
    await shot(page, `switch-open-${scheme}`)
    await page.keyboard.type('deu')
    await page.waitForTimeout(200)
    await shot(page, `switch-search-${scheme}`)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(1500)

    if (scheme === 'light') {
      const lang = await htmlAttr(page, 'lang')
      const shown = await trigger(page).innerText()
      const search = await page.locator('.search-trigger').innerText()
      const expected = de['Szukaj albo uruchom…']
      check(
        'choosing German applies at once',
        lang === 'de' && shown.includes('Deutsch'),
        `lang=${lang}, trigger=${shown}`
      )
      check('the interface text is German without a reload', search.includes(expected), search.trim())
      await page.reload()
      await page.waitForSelector('.lang-select-toolbar .lang-trigger')
      await page.waitForTimeout(1500)
      check('the choice is remembered after a reload', (await htmlAttr(page, 'lang')) === 'de')
    }
    await shot(page, `app-de-${scheme}`)

    await choose(page, '日本')
    check(`Japanese applies (${scheme})`, (await htmlAttr(page, 'lang')) === 'ja')
    await shot(page, `app-ja-${scheme}`)

    await choose(page, 'arab')
    const dir = await htmlAttr(page, 'dir')
    const bar = await page.locator('[data-rail="bar"]').boundingBox()
    const actions = await page.locator('.title-actions').boundingBox()
    check(`Arabic sets dir="rtl" (${scheme})`, dir === 'rtl', `dir=${dir}`)
    check(
      `the layout mirrors in Arabic (${scheme})`,
      !!bar && !!actions && bar.x > 1440 / 2 && actions.x < 1440 / 2,
      `sidebar rail x=${bar?.x}, title actions x=${actions?.x}`
    )
    await shot(page, `app-ar-${scheme}`)
    if (scheme === 'light') {
      const views = [
        'agents',
        'tasks',
        'code',
        'pipelines',
        'skills',
        'audits',
        'docker',
        'worktrees',
        'plan',
        'documents',
        'settings'
      ]
      await inTurn(views, async (view) => {
        await openView(page, view, 900)
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        )
        check(`RTL ${view} has no horizontal overflow`, overflow <= 1, `${overflow} px`)
        await shot(page, `rtl-${view}`)
      })
    }

    await openView(page, 'settings', 600)
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('skribly:settings-section', { detail: 'language' })))
    await choose(page, 'pols')
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('skribly:settings-section', { detail: 'language' })))
    await page.waitForTimeout(1500)
    const cards = await page.locator('.translate-lang').count()
    if (scheme === 'light')
      check('Translate the Agent lists the languages with completeness', cards >= 10, `${cards} languages`)
    await shot(page, `settings-translate-${scheme}`)
    await page.locator('.translate-lang').filter({ hasText: 'Deutsch' }).first().click()
    await page.waitForTimeout(600)
    await shot(page, `settings-translate-table-${scheme}`)
    await context.close()
  }
}

try {
  await runScheme('light')
  await runScheme('dark')
  const system = await newPage({ locale: 'ja-JP', language: 'system' })
  await system.page.waitForTimeout(1200)
  check('System follows the system language', (await htmlAttr(system.page, 'lang')) === 'ja')
  await system.context.close()
  const unknown = await newPage({ locale: 'nl-NL', language: 'system' })
  await unknown.page.waitForTimeout(1200)
  check(
    'System falls back to English for a language that is not installed',
    (await htmlAttr(unknown.page, 'lang')) === 'en'
  )
  await unknown.context.close()
} finally {
  await browser.close()
  await server.close()
}

const failed = results.filter((r) => !r.ok)
process.stdout.write(`${results.length - failed.length} of ${results.length} checks passed\n`)
process.exit(failed.length ? 1 : 0)
