/*
 * End-to-end check of the prompt suggestions in the agent panel of the built app, on a seeded project with a local
 * task whose worktree is the project folder, one skill installed for Claude Code from a seeded skills repository
 * without its CLI (so the installed folders are read), and a saved chat in the panel, so no agent needs to be
 * installed. The empty input offers to resume the task, a slash lists the skill with its description, the arrows
 * mark an option and Tab or Enter put it in the input, a colon in the middle of a message lists the same skill and
 * puts its text there, Escape closes the list, a prompt saved from the toolbar is
 * offered again while typing, the list stays inside a narrow window, axe finds nothing in the light and dark themes,
 * and the switch in Settings → Agents turns the suggestions off. Between the steps the input is emptied, left and
 * focused again; it is left with a blur, not a click on the panel head, since in a narrow window the panel sits under
 * the main area and the open list rises over its head.
 * Run: npm run build, then npm run test:e2e -- prompt-suggestions
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { composerMenu, clickSwitch, launchApp, openView, setTheme, settle, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
let launched: Launched
let project = ''

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-prompts-'))
  const task = path.join(project, '.skribly', 'tasks', 'T-1')
  fs.mkdirSync(task, { recursive: true })
  fs.writeFileSync(path.join(task, 'meta.json'), JSON.stringify({ key: 'T-1', title: 'Stop times', worktree: project }))
  fs.writeFileSync(path.join(task, 'STATE.md'), 'Etap: implementacja\n')
  const skill = path.join(project, '.claude', 'skills', 'review')
  fs.mkdirSync(skill, { recursive: true })
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: review\ndescription: Review the diff\n---\nReview.\n')
  const repo = path.join(dir, 'agent-skills')
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true })
  fs.writeFileSync(
    path.join(repo, 'skills.json'),
    JSON.stringify({
      skills: [{ name: 'review', title: 'Review', description: 'Review the diff', targets: ['claude'] }]
    })
  )
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-11-15T10:00:00Z', config: {} }
    ])
  )
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([
      {
        id: 'chat-e2e',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Claude Code 1',
        allowEdits: true,
        busy: false,
        messages: [],
        dock: true
      }
    ])
  )
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

const composer = (page: Page) => page.locator('.dock textarea')
const suggestions = (page: Page) => page.getByRole('listbox', { name: 'Prompt suggestions' })

async function openDock(page: Page): Promise<void> {
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await composer(page).waitFor({ state: 'visible' })
}

async function emptyAndFocus(page: Page): Promise<void> {
  await composer(page).fill('')
  await composer(page).blur()
  await composer(page).focus()
}

test('the empty input offers to resume the task and Enter takes the marked starter', async () => {
  const { page } = launched
  await openDock(page)
  await emptyAndFocus(page)
  await expect(suggestions(page)).toBeVisible()
  const resume = suggestions(page).getByRole('option', { name: /Resume task T-1/ })
  await expect(resume).toBeVisible()
  await expect(composer(page)).not.toHaveAttribute('aria-activedescendant', /.+/)
  await page.keyboard.press('ArrowDown')
  await expect(composer(page)).toHaveAttribute('aria-activedescendant', /.+/)
  await expect(suggestions(page).getByRole('option', { selected: true })).toContainText('Resume task T-1')
  await page.keyboard.press('Enter')
  await expect(composer(page)).toHaveValue(/T-1/)
  await expect(suggestions(page)).toBeHidden()
})

test('a slash lists the project skill with its description and Tab takes it', async () => {
  const { page } = launched
  await openDock(page)
  await emptyAndFocus(page)
  await page.keyboard.type('/rev')
  const option = suggestions(page)
    .getByRole('option', { name: /\/review/ })
    .first()
  await expect(option).toContainText('Review the diff')
  await expect(option).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.dock [aria-live="polite"]').filter({ hasText: /suggestion/ })).toHaveCount(1)
  await page.keyboard.press('Tab')
  await expect(composer(page)).toHaveValue('/review ')
  await expect(composer(page)).toBeFocused()
})

test('a colon lists the project skill inside a message and Tab puts its text there', async () => {
  const { page } = launched
  await openDock(page)
  await emptyAndFocus(page)
  await page.keyboard.type('Before the commit :rev')
  const option = suggestions(page).getByRole('option', { name: /:review/ })
  await expect(option).toContainText('Review the diff')
  await expect(option).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Tab')
  await expect(composer(page)).toHaveValue('Before the commit Review.')
  await expect(composer(page)).toBeFocused()
  await expect(suggestions(page)).toBeHidden()
})

test('Escape closes the list until the text changes', async () => {
  const { page } = launched
  await openDock(page)
  await emptyAndFocus(page)
  await page.keyboard.type('/')
  await expect(suggestions(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(suggestions(page)).toBeHidden()
  await expect(composer(page)).toHaveValue('/')
  await page.keyboard.type('r')
  await expect(suggestions(page)).toBeVisible()
})

test('a saved prompt is offered again while typing', async () => {
  const { page } = launched
  await openDock(page)
  await emptyAndFocus(page)
  await page.keyboard.type('Explain the payment module and its tests')
  await (await composerMenu(page)).getByRole('menuitem', { name: 'Save this prompt' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Payment module')
  await dialog.getByRole('button', { name: 'Save prompt' }).click()
  await expect(dialog.getByText('Payment module', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await emptyAndFocus(page)
  await page.keyboard.type('payment')
  const option = suggestions(page).getByRole('option', { name: /Payment module/ })
  await expect(option).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(composer(page)).toHaveValue('Explain the payment module and its tests')
})

test('the list stays inside a narrow window', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 480, height: 800 })
  await settle(page, 300)
  await openDock(page)
  await emptyAndFocus(page)
  await page.keyboard.type('/')
  const box = (await suggestions(page).boundingBox()) ?? { x: -1, width: 0 }
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(480)
  await page.setViewportSize({ width: 1480, height: 920 })
  await settle(page, 300)
})

for (const theme of ['light', 'dark'] as const) {
  test(`axe finds no violation with the list open in the ${theme} theme`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    await settle(page, 300)
    await openDock(page)
    await emptyAndFocus(page)
    await page.keyboard.type('/')
    await page.keyboard.press('ArrowDown')
    await expect(suggestions(page)).toBeVisible()
    const result = await new AxeBuilder({ page }).include('.dock').withTags(TAGS).setLegacyMode().analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  })
}

test('the switch in Settings turns the suggestions off', async () => {
  const { page } = launched
  await openView(page, 'settings')
  await page
    .getByRole('button', { name: /^Agents/ })
    .first()
    .click()
  await page.getByRole('tab', { name: 'Prompts', exact: true }).click()
  const toggle = page.getByRole('switch', { name: 'Prompt suggestions' })
  await expect(toggle).toBeChecked()
  await clickSwitch(toggle)
  await expect(toggle).not.toBeChecked()
  await openDock(page)
  await emptyAndFocus(page)
  await page.keyboard.type('/')
  await expect(suggestions(page)).toBeHidden()
})
