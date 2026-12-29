/*
 * End-to-end check of the search in the messages of past sessions, on three made-up Claude Code session files in a
 * temporary CLAUDE_CONFIG_DIR: a word that stands only in a message is not found by the plain search, the empty list
 * offers the search in messages, the found session shows the part of the message with the hit and a masked key, the
 * marked row follows the keyboard and the choice is remembered. axe runs over the window in the light and dark themes.
 * When HISTORY_SHOTS names a folder, a screenshot in each of the two themes is saved there.
 * Run: npm run build, then npm run test:e2e -- history-messages
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, setTheme, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const KEY = ['ghp', 'A1b2C3d4'.repeat(5)].join('_')
let launched: Launched
let temp = ''

const session = (n: number, project: string, messages: [string, string]): void => {
  const id = `${String(n).repeat(8)}-1111-4111-8111-111111111111`
  const folder = path.join(temp, 'claude', 'projects', '-work-demo')
  const at = new Date(Date.now() - n * 3600_000)
  const lines = [
    { type: 'user', message: { content: messages[0] }, cwd: project, sessionId: id, timestamp: at.toISOString() },
    { type: 'assistant', message: { content: [{ type: 'text', text: messages[1] }] }, timestamp: at.toISOString() }
  ]
  fs.mkdirSync(folder, { recursive: true })
  const file = path.join(folder, `${id}.jsonl`)
  fs.writeFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(''))
  fs.utimesSync(file, at, at)
}

const seed = (dir: string): void => {
  const project = path.join(temp, 'demo')
  fs.mkdirSync(project)
  session(1, project, ['Update the release notes', 'The notes are ready.'])
  session(2, project, ['Fix the login test', `The cookie had the wrong path, and the token ${KEY} was in the log.`])
  session(3, project, ['Cookie banner', 'The banner is gone.'])
  const settings = path.join(dir, 'settings.json')
  const seeded = JSON.parse(fs.readFileSync(settings, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(
    settings,
    JSON.stringify({ ...seeded, historyConsent: { claude: true, codex: false, copilot: false } })
  )
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-11-15T10:00:00Z', config: {} }
    ])
  )
}

test.beforeAll(async () => {
  temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-history-'))
  launched = await launchApp(seed, { CLAUDE_CONFIG_DIR: path.join(temp, 'claude') })
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(temp, { recursive: true, force: true })
})

const box = (page: Page) => page.getByRole('combobox', { name: 'Search the session history' })
const rows = (page: Page) => page.getByRole('dialog').getByRole('option')

async function closeHistory(page: Page): Promise<void> {
  await box(page).press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
}

async function openHistory(page: Page): Promise<void> {
  await goTo(page, 'agents')
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(rows(page)).toHaveCount(3)
}

test('finds a session by a word of its messages and remembers the choice', async () => {
  const { page } = launched
  await openHistory(page)
  await box(page).fill('wrong path')
  await expect(rows(page)).toHaveCount(0)
  const offer = page.getByRole('dialog').getByRole('button', { name: 'Search in messages' })
  await expect(offer).toHaveCount(2)
  await offer.last().click()
  await expect(box(page)).toBeFocused()
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page)).toContainText('Fix the login test')
  await expect(rows(page).locator('mark')).toHaveText('wrong')
  await expect(rows(page).locator('.history-snippet')).toContainText('The cookie had the wrong path')
  await expect(rows(page).locator('.history-snippet')).not.toContainText(KEY.slice(4, 12))
  await expect(offer).toHaveAttribute('aria-pressed', 'true')

  await box(page).fill('cookie')
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).first()).toContainText('Cookie banner')
  await expect(rows(page).first()).toHaveAttribute('aria-selected', 'true')
  await box(page).press('ArrowDown')
  await expect(rows(page).last()).toHaveAttribute('aria-selected', 'true')
  await closeHistory(page)

  await openHistory(page)
  await expect(offer).toHaveAttribute('aria-pressed', 'true')
  await box(page).fill('path login')
  await expect(rows(page)).toHaveCount(1)
  await offer.focus()
  await page.keyboard.press('Space')
  await expect(rows(page)).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(rows(page)).toHaveCount(1)
  await closeHistory(page)
})

for (const theme of ['light', 'dark'] as const) {
  test(`the window with a found message has no WCAG violations in ${theme}`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    await openHistory(page)
    await box(page).fill('cookie')
    await expect(rows(page)).toHaveCount(2)
    const result = await new AxeBuilder({ page }).withTags(TAGS).include('[role="dialog"]').setLegacyMode().analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
    const shots = process.env.HISTORY_SHOTS
    if (shots) {
      fs.mkdirSync(shots, { recursive: true })
      await page.screenshot({ path: path.join(shots, `history-messages-${theme}.png`) })
    }
    await closeHistory(page)
  })
}
