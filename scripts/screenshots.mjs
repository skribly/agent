/*
 * Screenshots for the README and .docs/how-to from the demo mode (the interface in a browser on the data of
 * src/renderer/src/lib/mock.ts), first with the interface in English, then in Polish: a Polish file has the name of the
 * English one with the ending -pl. SKRIBLY_DEMO_LANG=en or pl takes one language only. A control that is not found is
 * named in the output, because the picture after it shows another state than it should.
 * Each JPEG is kept under 400 KB: a larger one is encoded again at a lower quality. The code-changes shot is the
 * review view without notes, so the two seeded notes are discarded first (Enter confirms the focused Discard button);
 * the theme shots end in the default mode (system, at night), so the status bar toggle later still goes to day.
 * Usage: npm run screenshots   (needs: npx playwright install chromium)
 */

import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { openView, root, seedSettings, startDemo, tryClick as clickIn } from './demo.mjs'

const out = path.join(root, '.docs', 'screenshots')
fs.mkdirSync(out, { recursive: true })

const LOCALES = { en: 'en-US', pl: 'pl-PL' }
const GOALS = {
  en: 'Add a CSV export of the delays with the same filters as the departures table',
  pl: 'Dodaj eksport opóźnień do CSV z tymi samymi filtrami co tabela odjazdów'
}
const MAX_BYTES = 400_000
const say = (...parts) => process.stdout.write(`${parts.join(' ')}\n`)

const { server, url } = await startDemo()
const browser = await chromium.launch()

async function take(language) {
  const context = await browser.newContext({
    viewport: { width: 1480, height: 920 },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
    locale: LOCALES[language]
  })
  await seedSettings(context, { language })
  const page = await context.newPage()
  const pause = (ms) => page.waitForTimeout(ms)
  const capture = async (quality) => {
    const image = await page.screenshot({ type: 'jpeg', quality })
    return image.length > MAX_BYTES && quality > 50 ? capture(quality - 6) : { image, quality }
  }
  const shot = async (name) => {
    await page.mouse.move(1479, 919)
    await page.addStyleTag({ content: '.toasts { display: none !important; }' })
    await pause(1200)
    const { image, quality } = await capture(86)
    const file = `${name}${language === 'en' ? '' : `-${language}`}.jpg`
    fs.writeFileSync(path.join(out, file), image)
    say('✓', file, `${Math.round(image.length / 1024)} KB, quality ${quality}`)
  }
  const open = (id) => openView(page, id)
  const tryClick = async (selector, wait) => {
    const done = await clickIn(page, selector, wait)
    if (!done) say('!', language, 'not found:', selector)
    return done
  }

  await page.goto(url)
  const tour = page.locator('.tour-card')
  await tour.waitFor({ timeout: 30_000 }).catch(() => say('!', language, 'the guide did not start'))
  await pause(1800)
  if (await tour.count()) {
    await tryClick('.tour-card button.bg-accent', 1600)
    await shot('tour')
    await page.keyboard.press('Escape')
    await pause(500)
  }

  await shot('dashboard')
  await tryClick('.card:has(.kind-toggle) .card-title button', 1600)
  await shot('usage-board')
  await page.keyboard.press('Escape')
  await pause(500)
  await page.keyboard.press('ControlOrMeta+Shift+U')
  await page
    .locator('.inbox-item.r-blocked')
    .first()
    .waitFor({ timeout: 40000 })
    .catch(() => undefined)
  await shot('inbox')
  await tryClick('[data-tour="inbox"]', 600)
  await pause(2500)
  await shot('agents')
  await tryClick('[data-tour="herdr"]', 1500)
  await shot('herdr')
  await tryClick('[data-tour="herdr"]', 600)
  await open('tasks')
  await page
    .locator('[data-tour="tasks-list"] .list-item')
    .nth(3)
    .waitFor({ timeout: 8000 })
    .catch(() => undefined)
  await tryClick('[data-tour="tasks-list"] .list-item >> nth=3', 1200)
  await shot('tasks')
  await open('code')
  await page
    .locator('.git-file')
    .first()
    .waitFor({ timeout: 8000 })
    .catch(() => undefined)
  await tryClick('.git-file >> nth=3', 2800)
  await shot('code-review')
  await tryClick('.note-panel button.bg-accent', 1200)
  await shot('code-review-send')
  await tryClick('[role="dialog"] button:has-text("Cancel"), [role="dialog"] button:has-text("Anuluj")', 600)
  if (await tryClick('.note-panel button:has(svg.lucide-trash-2)', 600)) {
    await page.keyboard.press('Enter')
    await pause(900)
  }
  await tryClick('.git-file >> nth=0', 2800)
  await shot('code-changes')
  await tryClick(
    '[role="radiogroup"] button:has([title="Historia"]), [role="radiogroup"] button:has([title="History"])',
    1200
  )
  await shot('code-history')
  await open('pipelines')
  await page.fill('[data-tour="pipeline-run"] input', GOALS[language]).catch(() => undefined)
  await tryClick('[data-tour="pipeline-run"] button.bg-accent', 4500)
  await shot('pipelines')
  await open('skills')
  await shot('skills')
  await open('audits')
  await tryClick('.toolbar button.bg-accent', 2200)
  await tryClick('.table tbody tr >> nth=0', 500)
  await shot('audits')
  await open('claude')
  await pause(800)
  await shot('plugins')
  await tryClick('[role="radiogroup"] button >> text=/Serwery MCP|MCP servers/i', 900)
  await shot('mcp')
  await tryClick('.plugin-row:has-text("playwright") button:has(svg.lucide-activity)', 700)
  await tryClick('[role="dialog"] button.bg-accent', 1800)
  await shot('mcp-test')
  await tryClick('[role="dialog"] button >> text=/^(Close|Zamknij)$/', 400)
  await tryClick('[role="radiogroup"] button:has(svg.lucide-puzzle)', 1200)
  await shot('extensions')
  await tryClick('[role="radiogroup"] button:has-text("Claude Design")', 900)
  await shot('claude-design')
  await open('browser')
  await shot('browser')
  await open('docker')
  await page
    .locator('.card')
    .first()
    .waitFor({ timeout: 8000 })
    .catch(() => undefined)
  await shot('docker')
  await open('help')
  await shot('help')
  await open('themes')
  await shot('themes')
  await open('settings')
  await shot('settings')
  const themeMode = async (icon, name) => {
    await tryClick(`[role="radio"]:has(svg.lucide-${icon})`, 1400)
    if (name) await shot(name)
  }
  await themeMode('contrast', 'theme-contrast')
  await themeMode('sun', 'theme-light')
  await page.emulateMedia({ colorScheme: 'light' })
  await themeMode('monitor', 'theme-system')
  await page.emulateMedia({ colorScheme: 'dark' })
  await tryClick('.list-item:has(svg.lucide-accessibility)', 900)
  await shot('settings-accessibility')
  await tryClick('.list-item:has(svg.lucide-sliders-horizontal)', 900)
  await shot('settings-general')
  await tryClick('.list-item:has(svg.lucide-shield-check)', 900)
  await shot('privacy')
  await tryClick('.list-item:has(svg.lucide-arrow-left-right)', 900)
  await tryClick(
    '.card:has-text("Import from other tools") button:has-text("Preview"), .card:has-text("Import z innych narzędzi") button:has-text("Podgląd") >> nth=2',
    900
  )
  await shot('import-export')

  await open('agents')
  await page.keyboard.press('ControlOrMeta+Shift+A')
  await pause(1800)
  await shot('panel')
  await page.keyboard.press('ControlOrMeta+Shift+A')
  await pause(600)
  await tryClick('button >> text=/^(History|Historia)$/', 1800)
  await shot('session-history')
  await page.keyboard.press('Escape')
  await pause(500)

  await open('worktrees')
  await tryClick('[data-row*="WEB-139"]', 700)
  await shot('worktrees')
  await open('resources')
  await tryClick('[data-pane-row]', 900)
  await shot('resources')

  await open('home')
  await page.emulateMedia({ colorScheme: 'light' })
  await tryClick('.statusbar .status-pill:has(svg.lucide-moon), .statusbar .status-pill:has(svg.lucide-sun)', 1200)
  await shot('dashboard-light')

  await open('plan')
  await shot('plan')
  await open('documents')
  await shot('documents')
  await open('home')
  await page.keyboard.press('ControlOrMeta+K')
  await pause(900)
  await shot('palette')
  await page.keyboard.press('Escape')
  await pause(400)

  await page.goto(`${url}?demo=no-project`)
  await pause(2500)
  await open('code')
  await shot('no-project')
  await context.close()
}

const only = process.env.SKRIBLY_DEMO_LANG
await take(only || 'en')
if (!only) await take('pl')

await browser.close()
await server.close()
