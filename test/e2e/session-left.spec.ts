/*
 * End-to-end check of the reminder about sessions left without a snooze, on a seeded project with saved chats and the
 * times of their last activity, so no agent needs to be installed. A message at the start names their number, the
 * inbox lists them from the longest left one, a pinned and a recent session stay out, and axe finds nothing in the
 * light and dark themes and in the narrowest window the app allows. A snooze for a week, the settled mark and going back to a session each take it
 * off the list with the focus on the next row, a restart says nothing again, and the setting "Never" ends the list.
 * SKRIBLY_E2E_SHOTS=<folder> saves screenshots there. Run: npm run build, then npm run test:e2e -- session-left
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, setTheme, settle, type Launched } from './helpers'

const DAY = 86_400_000
const LEFT_DAYS: Record<string, number> = { Alpha: 4, Beta: 12, Gamma: 6, Delta: 9, Epsilon: 1 }
const ACTIVITY = 'session-activity.json'
const PARKS = 'session-park.json'
let launched: Launched
let project = ''
let data = ''

const idOf = (title: string): string => `chat-${title.toLowerCase()}`
const read = (name: string): Record<string, Record<string, unknown>> =>
  JSON.parse(fs.readFileSync(path.join(data, name), 'utf8')) as Record<string, Record<string, unknown>>

const seed = (dir: string): void => {
  data = dir
  const now = Date.now()
  const save = (name: string, value: unknown): void => fs.writeFileSync(path.join(dir, name), JSON.stringify(value))
  save('projects.json', [
    { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
  ])
  save(
    'chats.json',
    Object.keys(LEFT_DAYS).map((title) => ({
      id: idOf(title),
      agent: 'claude',
      cwd: project,
      projectId: 'p1',
      title,
      allowEdits: false,
      busy: false,
      messages: [{ role: 'user', text: `Work on ${title}` }]
    }))
  )
  save(ACTIVITY, Object.fromEntries(Object.entries(LEFT_DAYS).map(([t, days]) => [idOf(t), { at: now - days * DAY }])))
  save(PARKS, { [idOf('Delta')]: { pinned: true } })
}

const inbox = (page: Page) => page.getByRole('button', { name: /^Inbox/ })
const rows = (page: Page) => page.locator('.left-sessions .inbox-open')
const row = (page: Page, title: string) => page.locator('.left-item').filter({ hasText: title })
const expectLeft = async (page: Page, ...titles: string[]): Promise<void> => {
  await expect(rows(page).locator('strong')).toHaveText(titles)
}

async function expectAccessible(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include('.inbox')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .setLegacyMode()
    .analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
}

async function shot(page: Page, name: string): Promise<void> {
  const folder = process.env.SKRIBLY_E2E_SHOTS
  if (!folder) return
  fs.mkdirSync(folder, { recursive: true })
  await page.screenshot({ path: path.join(folder, `${name}.png`) })
}

test.beforeAll(async () => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-left-'))
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('a message and the number on the inbox tell about sessions that were left', async () => {
  const { page } = launched
  await expect(page.locator('.toasts')).toContainText('Sessions you left: 3.')
  await goTo(page, 'agents')
  await expect(inbox(page)).toContainText('3')
  await inbox(page).click()
  await expect(page.getByRole('heading', { name: 'Sessions you left (3)' })).toBeVisible()
  await expectLeft(page, 'Beta', 'Gamma', 'Alpha')
  await expect(row(page, 'Beta')).toContainText('Last activity: 12 days ago')
  await expect(page.getByText('Nobody is waiting for you')).toHaveCount(0)
})

test('the list works from the keyboard and passes axe in light, dark and in the narrowest window', async () => {
  const { page } = launched
  await expect(rows(page).first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(rows(page).nth(1)).toBeFocused()
  await expectAccessible(page)
  await shot(page, 'left-light')
  await setTheme(page, 'dark')
  await expectAccessible(page)
  await shot(page, 'left-dark')
  await page.setViewportSize({ width: 640, height: 480 })
  await settle(page, 300)
  await expectAccessible(page)
  const beyond = await page.locator('.left-item').evaluateAll(
    (items) =>
      items.filter((item) => {
        const list = item.closest('.inbox')?.getBoundingClientRect()
        return !list || [...item.querySelectorAll('button')].some((b) => b.getBoundingClientRect().right > list.right)
      }).length
  )
  expect(beyond).toBe(0)
  await shot(page, 'left-640')
  await page.setViewportSize({ width: 1480, height: 920 })
  await setTheme(page, 'light')
})

test('a snooze for a week takes the session off the list and the focus goes to the next one', async () => {
  const { page } = launched
  await row(page, 'Beta').getByRole('button', { name: 'Snooze the session: Beta' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Sessions you left (3)' })).toBeVisible()
  await row(page, 'Beta').getByRole('button', { name: 'Snooze the session: Beta' }).click()
  await page.getByRole('button', { name: 'For a week' }).click()
  await expectLeft(page, 'Gamma', 'Alpha')
  await expect(rows(page).first()).toBeFocused()
  await expect
    .poll(() => Math.round(((read(PARKS)[idOf('Beta')]?.snoozeUntil as number) - Date.now()) / DAY))
    .toBeGreaterThan(5)
})

test('the settled mark takes the last row away and the focus goes to the one before', async () => {
  const { page } = launched
  await row(page, 'Alpha').getByRole('button', { name: 'Mark the session as settled: Alpha' }).click()
  await expectLeft(page, 'Gamma')
  await expect(rows(page).first()).toBeFocused()
  await expect.poll(() => typeof read(PARKS)[idOf('Alpha')]?.settledAt).toBe('number')
})

test('a restart says nothing again about a session that was announced', async () => {
  const saved = [ACTIVITY, PARKS, 'Local Storage'].map((name) => [name, path.join(os.tmpdir(), `left-${name}`)])
  await launched.app.evaluate(({ session }) => session.defaultSession.flushStorageData())
  for (const [name, copy] of saved) fs.cpSync(path.join(data, name), copy, { recursive: true })
  await launched.close()
  launched = await launchApp((dir) => {
    seed(dir)
    for (const [name, copy] of saved) {
      fs.cpSync(copy, path.join(dir, name), { recursive: true })
      fs.rmSync(copy, { recursive: true, force: true })
    }
  })
  const { page } = launched
  await goTo(page, 'agents')
  await expect(inbox(page)).toContainText('1')
  await expect(page.locator('.toasts').filter({ hasText: 'you left' })).toHaveCount(0)
})

test('going back to a session counts as activity', async () => {
  const { page } = launched
  await inbox(page).click()
  await rows(page).first().press('Enter')
  await expect(page.locator('.inbox')).toHaveCount(0)
  await expect(page.locator(`[data-pane="${idOf('Gamma')}"]`)).toBeVisible()
  await expect(inbox(page)).not.toContainText('1')
  await expect.poll(() => Date.now() - (read(ACTIVITY)[idOf('Gamma')].at as number)).toBeLessThan(DAY)
})

test('the setting changes the number of days and never ends the reminder', async () => {
  const { page } = launched
  await goTo(page, 'agents')
  await expect(inbox(page)).not.toContainText('1')
  const choose = async (option: string): Promise<void> => {
    await goTo(page, 'settings')
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('skribly:settings-section', { detail: 'control' })))
    await page.getByLabel('Remind about sessions you left').click()
    await page.getByRole('option', { name: option, exact: true }).click()
    await goTo(page, 'agents')
  }
  await choose('1 day')
  await inbox(page).click()
  await expectLeft(page, 'Epsilon')
  await page.keyboard.press('Escape')
  await choose('Never')
  await expect(inbox(page)).not.toContainText('1')
})
