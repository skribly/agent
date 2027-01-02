/*
 * End-to-end check of the bar under the message field in the built app, on a seeded chat. At a narrow and a wide agent
 * panel its controls stand on one line inside the field, the rest is in one menu with names, steering can be switched
 * there, a goal is set from the menu and cleared from its own, the model shows a readable name, and axe finds nothing.
 * Run: npm run build, then npm run test:e2e -- composer-bar
 */
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { composerMenu, launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-composer-'))
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([
      {
        id: 'chat-main',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Stop times',
        permissionMode: 'accept-edits',
        effort: 'xhigh',
        busy: false,
        stats: { model: 'claude-opus-5-6', tokens: 48000, contextWindow: 200000, subagents: 0 },
        messages: [
          { role: 'user', text: 'Fix the stop times' },
          { role: 'agent', text: 'Fixed.' }
        ],
        dock: true
      },
      {
        id: 'chat-rules',
        agent: 'opencode',
        cwd: project,
        projectId: 'p1',
        title: 'Own rules',
        busy: false,
        messages: [{ role: 'user', text: 'Hello' }],
        dock: true
      }
    ])
  )
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

const pick = async (page: Page, title: string): Promise<void> => {
  await page.locator('.dock').getByRole('button', { name: 'Conversations in this project' }).click()
  await page.locator('.tb-item .tb-row').getByText(title, { exact: true }).click()
}

const resize = (page: Page, width: number) =>
  page.evaluate((w) => {
    document.querySelectorAll<HTMLElement>('.composer-box').forEach((box) => (box.style.width = `${w}px`))
  }, width)

const layout = (page: Page) =>
  page.locator('.dock .composer-bar').evaluate((el) => {
    const outer = el.getBoundingClientRect()
    const inner = [...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect())
    return {
      rows: new Set(inner.map((r) => Math.round((r.top + r.bottom) / 2 / 6))).size,
      inside: inner.every((r) => r.left >= outer.left && r.right <= outer.right + 0.5),
      apart: inner.every((r, i) => i === 0 || r.left >= inner[i - 1].right - 0.5)
    }
  })

for (const width of [320, 640])
  test(`the bar is one row inside the field at ${width} px`, async () => {
    const { page } = launched
    await pick(page, 'Own rules')
    await expect(page.locator('.dock .composer-bar .own-rules')).toBeVisible()
    await resize(page, width)
    expect(await layout(page)).toEqual({ rows: 1, inside: true, apart: true })
    await pick(page, 'Stop times')
    await expect(page.locator('.dock .composer-bar').getByRole('button', { name: /Opus 5\.6/ })).toBeVisible()
    await resize(page, width)
    expect(await layout(page)).toEqual({ rows: 1, inside: true, apart: true })
  })

test('the menu switches steering and sets a goal that has its own menu', async () => {
  const { page } = launched
  const steer = (await composerMenu(page)).getByRole('menuitemcheckbox', { name: /Steer mid-turn/ })
  await expect(steer).toHaveAttribute('aria-checked', 'true')
  await steer.click()
  await expect(steer).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('Escape')

  await (await composerMenu(page)).getByRole('menuitem', { name: 'Set a goal' }).click()
  await expect(page.locator('.dock .composer-goal input')).toBeFocused()
  await page.keyboard.type('Times are right')
  await page.keyboard.press('Enter')
  const goal = page.locator('.dock .composer-goal')
  await expect(goal).toContainText('Times are right')
  await goal.getByRole('button', { name: 'Goal actions' }).click()
  await page.getByRole('menuitem', { name: 'Clear the goal' }).click()
  await expect(goal).toHaveCount(0)
})

test('the slash command of the menu lands in the field with the focus', async () => {
  const { page } = launched
  const field = page.locator('.dock textarea')
  await (await composerMenu(page)).getByRole('menuitem', { name: 'Commands' }).click()
  await expect(field).toHaveValue('/')
  await expect(field).toBeFocused()
  await field.fill('')
})

test('the effort is a scale, and axe finds nothing in the open menu', async () => {
  const { page } = launched
  await pick(page, 'Stop times')
  await page
    .locator('.dock .composer-bar')
    .getByRole('button', { name: /Opus 5\.6/ })
    .click()
  const scale = page.getByRole('group', { name: 'Effort' })
  await expect(scale.locator('.on')).toHaveCount(4)
  await scale.getByRole('button').nth(1).click()
  await expect(scale.locator('.on')).toHaveCount(2)
  const results = await new AxeBuilder({ page })
    .include('.dock')
    .include('.tb-popover')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  expect(results.violations.map((v) => v.id)).toEqual([])
  await page.keyboard.press('Escape')
})

test('the hint of a button does not stay after its popover is closed with Escape', async () => {
  const { page } = launched
  const button = page.locator('.dock').getByRole('button', { name: 'Conversations in this project' })
  await page.mouse.move(5, 300)
  await button.hover()
  await expect(page.getByRole('tooltip')).toBeVisible()
  await button.click()
  await expect(page.locator('.tb-popover')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.tb-popover')).toHaveCount(0)
  await page.waitForTimeout(900)
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await page.mouse.move(5, 300)
  await page.mouse.move(8, 300)
  await button.hover()
  await expect(page.getByRole('tooltip')).toBeVisible()
  await page.mouse.move(5, 300)
})
