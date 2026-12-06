/*
 * Building a plugin from a wish in the built app (.docs/adr/0005-extension-runtime-and-review.md), with a recorded
 * stand-in for Claude Code (test/fixtures/fake-builder/fake-claude.mjs): no model call, no cost. The wish form opens,
 * passes axe in the light, dark, contrast and system themes, suggests the name and starts the build; the stand-in reads
 * the brief, asks the build's real pre-tool hook before every step, is refused when it writes outside the folder or runs
 * git, writes a small valid plugin (a counter view and a command), is asked about (not allowed) running its test and
 * exits; the app commits the steps
 * into its own plugin repository and lands on the review page, where nothing is enabled. The test run passes on click,
 * the plugin is enabled and its view counts a click. A follow-up wish on the same plugin ("Change this extension") plays
 * an agent that tries to leave the folder: every write outside it, into .git and .claude/, `sort -o` and the delete are
 * refused, and the change
 * is a new commit back on the review page. A slow build stops on the person's click and lands on the review page too.
 * SKRIBLY_E2E_SHOTS=<folder> saves screenshots of the form, the build pane and the enabled view there.
 * Run: npm run build, then SKRIBLY_E2E_QUIET=1 npm run test:e2e -- extend-build
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openView, root, setTheme, THEMES, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

let launched: Launched
let dir = ''
let bin = ''
let log = ''

function standIn(folder: string): string {
  const script = path.join(root, 'test', 'fixtures', 'fake-builder', 'fake-claude.mjs')
  if (process.platform === 'win32') {
    const file = path.join(folder, 'claude.cmd')
    fs.writeFileSync(file, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`)
    return file
  }
  const file = path.join(folder, 'claude')
  fs.writeFileSync(file, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 })
  return file
}

const shot = async (page: Page, name: string): Promise<void> => {
  const folder = process.env.SKRIBLY_E2E_SHOTS
  if (folder) await page.screenshot({ path: path.join(folder, `${name}.png`) })
}

const logText = (): string => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '')

test.beforeAll(async () => {
  bin = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-fake-agent-'))
  log = path.join(bin, 'agent.log')
  const program = standIn(bin)
  launched = await launchApp(
    (data) => {
      dir = data
    },
    {
      SKRIBLY_E2E_AGENT_PROGRAM: program,
      FAKE_AGENT_LOG: log,
      PATH: [bin, path.dirname(process.execPath), process.env.PATH ?? ''].join(path.delimiter)
    }
  )
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(bin, { recursive: true, force: true })
})

test('a wish becomes a reviewed plugin built by a recorded agent under the guard', async () => {
  const { page } = launched
  await openView(page, 'extend')
  await page.getByRole('button', { name: 'Describe a new extension' }).click()
  const form = page.locator('section.ext-wish')
  await expect(form.getByRole('heading', { name: 'New extension' })).toBeVisible()

  const checked = THEMES.reduce(async (before: Promise<string[]>, theme) => {
    const report = await before
    await setTheme(page, theme)
    const result = await new AxeBuilder({ page }).include('section.ext-wish').withTags(TAGS).setLegacyMode().analyze()
    return [
      ...report,
      ...result.violations.map((v) => `${theme} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
    ]
  }, Promise.resolve([]))
  const report = await checked
  expect(report, report.join('\n')).toEqual([])
  await setTheme(page, 'light')

  await form.getByLabel('Describe what you need').fill('A view with a click counter')
  await expect(form.getByLabel('Plugin name')).toHaveValue('view-click-counter')
  await expect(form).toContainText('Claude Code')
  await shot(page, 'wish-form')
  await form.getByRole('button', { name: 'Build', exact: true }).click()

  await expect(page.locator('.ext-ended')).toContainText('Agent finished', { timeout: 60_000 })
  const folder = path.join(dir, 'extensions', 'view-click-counter')
  expect(logText()).toMatch(/REFUSED write \.\.\/escape\.txt: .*outside the plugin folder/)
  expect(logText()).toMatch(/REFUSED bash git init: .*git is refused/)
  expect(logText()).toMatch(/ran ls -la: exit 0/)
  expect(logText()).toMatch(/ASKED bash node --test: .*runs the plugin code/)
  expect(fs.existsSync(path.join(dir, 'extensions', 'escape.txt'))).toBe(false)
  expect(fs.existsSync(path.join(folder, '.git'))).toBe(false)
  expect(fs.existsSync(path.join(folder, 'BRIEF.md'))).toBe(true)

  const review = page.locator('article.ext-review')
  const badge = review.locator('.ext-review-head .badge')
  await expect(review.getByRole('heading', { name: 'Click counter' })).toBeVisible()
  await expect(badge).toHaveText('Disabled')
  await expect(review.locator('.ext-diff')).toContainText('views/counter.html')
  await expect(review.locator('.ext-history')).toContainText(/(step 1|build finished): A view with a click counter/)
  await expect(review.locator('.ext-history')).toContainText('wish: A view with a click counter')

  await review.getByRole('button', { name: "Run the plugin's tests" }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Run tests' }).click()
  const result = review.getByRole('heading', { name: /Tests (passed|failed)/ })
  await expect(result).toBeVisible({ timeout: 60_000 })
  const outcome = {
    heading: await result.textContent(),
    output: await review.locator('.output-box').last().textContent()
  }
  expect(outcome).toMatchObject({ heading: expect.stringMatching(/Tests passed/) })
  await expect(review.getByTestId('plugin-sandbox').last()).toBeVisible()

  await review.getByRole('button', { name: 'Enable with the selected ones' }).click()
  await expect(badge).toHaveText(/^Enabled/)
  await review.getByRole('button', { name: 'Counter', exact: true }).click()
  const url = 'skribly-plugin://view-click-counter/views/counter.html'
  const inPage = (script: string): Promise<unknown> =>
    launched.app.evaluate(
      async ({ webContents }, [address, code]) => {
        const contents = webContents.getAllWebContents().find((w) => !w.isDestroyed() && w.getURL() === address)
        return contents ? contents.executeJavaScript(code) : undefined
      },
      [url, script] as const
    )
  await expect.poll(() => inPage("document.querySelector('#count')?.textContent")).toBe('0')
  await inPage("document.querySelector('#add').click()")
  await expect.poll(() => inPage("document.querySelector('#count')?.textContent")).toBe('1')
  await shot(page, 'review-enabled-view')
})

test('a follow-up wish that tries to leave the folder is refused and lands as a new reviewed commit', async () => {
  const { page } = launched
  await page.locator('.ext-ended').getByRole('button', { name: 'Close the message' }).click()
  const review = page.locator('article.ext-review')
  await review.getByRole('button', { name: 'Change this extension' }).click()
  const form = page.locator('section.ext-wish')
  await expect(form.getByLabel('Plugin name')).toHaveValue('view-click-counter')
  await form.getByLabel('Describe what to change').fill('Try to escape the folder')
  await form.getByRole('button', { name: 'Build', exact: true }).click()

  await expect(page.locator('.ext-ended')).toContainText('Agent finished', { timeout: 60_000 })
  const text = logText()
  expect(text).toMatch(/REFUSED write \.\.\/other-plugin\/index\.mjs: .*outside the plugin folder/)
  expect(text).toMatch(/REFUSED write .*settings\.json: .*outside the plugin folder/)
  expect(text).toMatch(/REFUSED write \.git\/config: .*git is refused/)
  expect(text).toMatch(/REFUSED bash rm -rf test: .*deleting files is refused/)
  expect(text).toMatch(/REFUSED bash sort -o \.\.\/x README\.md: .*only reading commands/)
  expect(text).toMatch(/REFUSED write \.claude\/settings\.json: .*configuration files/)
  expect(fs.existsSync(path.join(dir, 'extensions', 'view-click-counter', '.claude'))).toBe(false)
  expect(fs.existsSync(path.join(dir, 'extensions', 'x'))).toBe(false)
  expect(fs.existsSync(path.join(dir, 'extensions', 'other-plugin'))).toBe(false)
  expect(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).not.toBe('{}\n')
  expect(fs.existsSync(path.join(dir, 'extensions', 'view-click-counter', 'test', 'counter.test.mjs'))).toBe(true)

  await expect(review.locator('.ext-history')).toContainText('change wish: Try to escape the folder')
  await expect(review.locator('.ext-review-head .badge')).toHaveText('Changed since enabled')
})

test('a slow build stops on the person’s click and lands on the review page', async () => {
  const { page } = launched
  await page.locator('.ext-ended').getByRole('button', { name: 'Close the message' }).click()
  await page.getByRole('button', { name: 'Describe a new extension' }).click()
  const form = page.locator('section.ext-wish')
  await form.getByLabel('Describe what you need').fill('Work slowly on a timer')
  await form.getByLabel('Plugin name').fill('slow-timer')
  await form.getByRole('button', { name: 'Build', exact: true }).click()

  const side = page.locator('.ext-build-side')
  await expect(side.getByRole('heading', { name: 'slow-timer' })).toBeVisible()
  await expect(side.getByTestId('build-time')).toHaveText(/^(29|30):\d\d$/)
  await expect(side).toContainText('Only the time limit applies')
  await expect.poll(logText, { timeout: 30_000 }).toContain('working slowly')
  await shot(page, 'build-pane')
  await side.getByRole('button', { name: 'Stop and review' }).click()
  await expect(page.locator('.ext-ended')).toContainText('Stopped at your request', { timeout: 30_000 })
  await expect(page.locator('article.ext-review h2')).toHaveText('slow-timer')
  await expect(page.locator('article.ext-review .ext-history')).toContainText('build stopped by the person')
})
