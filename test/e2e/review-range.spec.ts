/*
 * End-to-end check of the "between two points" scope of the review page on a real git repository: the page starts from
 * the commit before the newest one, two commits chosen in the lists show what changed between them, the swap button turns
 * the changes round and says so, a turn of a chat with a stand-in agent (fake-agent.ts, macOS and Linux only) becomes a
 * point, and the History panel opens the page from a commit.
 * axe finds nothing in the light and dark themes, wide and narrow. When RANGE_SHOTS names a folder, screenshots are saved
 * there.
 * Run: npm run build, then npm run test:e2e -- review-range
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fakeAgent, type FakeAgent } from './fake-agent'
import { launchApp, openView, setTheme, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const STAND_IN = process.platform !== 'win32'
let launched: Launched
let agent: FakeAgent | undefined
let project = ''

const write = (name: string, text: string): void => fs.writeFileSync(path.join(project, name), text)
const commit = (subject: string, day: number): void => {
  const date = `2026-12-0${day}T10:00:00Z`
  const env = { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: project, env, stdio: 'ignore' })
  git('add', '.')
  git('-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', 'commit', '-q', '-m', subject)
}

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-range-'))
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: project })
  write('app.ts', 'export const a = 1\n')
  commit('first', 1)
  write('app.ts', 'export const a = 2\n')
  write('login.ts', 'export const login = true\n')
  commit('second', 2)
  write('app.ts', 'export const a = 3\n')
  commit('third', 3)
  write('notes.md', 'not committed yet\n')
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'range', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
}

test.beforeAll(async () => {
  if (STAND_IN) agent = fakeAgent()
  launched = await launchApp(seed, agent?.env)
  await agent?.ready(launched.page)
})

test.afterAll(async () => {
  await launched.close()
  agent?.remove()
  fs.rmSync(project, { recursive: true, force: true })
})

const picker = (page: Page) => page.getByRole('region', { name: 'Points to compare' })
const files = (page: Page) => page.locator('section.rv-file')
const paths = (page: Page) => files(page).evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.path))

async function choose(page: Page, end: 'From' | 'To', option: RegExp): Promise<void> {
  await picker(page).getByRole('button', { name: end }).click()
  await page.getByRole('option', { name: option }).click()
}

test('shows what changed between two chosen commits, and the same change backwards', async () => {
  const { page } = launched
  await openView(page, 'code')
  await page.getByRole('button', { name: 'Review changes' }).first().click()
  await page.getByRole('radio', { name: 'Between two points' }).click()
  await expect(picker(page).getByRole('button', { name: 'From' })).toContainText('second')
  await expect(picker(page).getByRole('button', { name: 'To' })).toContainText('Now')
  await expect.poll(() => paths(page)).toEqual(['app.ts', 'notes.md'])

  await choose(page, 'From', /^first/)
  await choose(page, 'To', /^second/)
  await expect.poll(() => paths(page)).toEqual(['app.ts', 'login.ts'])
  await expect(files(page).first().locator('.rv-line.rv-add')).toContainText('export const a = 2')
  await expect(page.getByText('so the changes are shown backwards')).toBeHidden()

  await page.getByRole('button', { name: 'Swap the points' }).click()
  await expect(page.getByText('so the changes are shown backwards')).toBeVisible()
  await expect(files(page).last().locator('.letter')).toHaveText('D')
})

test('the start of a turn is a point too', async () => {
  test.skip(!STAND_IN, 'the stand-in agent is a shell script')
  const { page } = launched
  await page.evaluate(
    (cwd) =>
      (window as unknown as { skribly: { invoke: (m: string, ...a: unknown[]) => Promise<void> } }).skribly.invoke(
        'chatSend',
        { chatId: 'range', agent: 'claude', cwd, text: 'hello', allowEdits: false }
      ),
    project
  )
  await page.getByRole('button', { name: 'Refresh the review' }).click()
  await expect
    .poll(async () => {
      await picker(page).getByRole('button', { name: 'From' }).click()
      const count = await page.getByRole('option', { name: /^Before the turn at/ }).count()
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Refresh the review' }).click()
      return count
    })
    .toBe(1)
  write('turn.md', 'by the agent\n')
  await choose(page, 'From', /^Before the turn at/)
  await choose(page, 'To', /^Now/)
  await expect.poll(() => paths(page)).toEqual(['turn.md'])
  agent?.finish('done')
})

test('a commit of the history opens the page with that commit as the first point', async () => {
  const { page } = launched
  await page.getByRole('radio', { name: 'Uncommitted' }).click()
  await page.getByRole('radio', { name: 'History' }).click()
  await page.getByRole('treeitem', { name: /first/ }).click()
  await page.getByRole('button', { name: 'Compare with another point' }).click()
  await expect(picker(page).getByRole('button', { name: 'From' })).toContainText('first')
  await expect.poll(() => paths(page)).toEqual(['app.ts', 'login.ts', 'notes.md', ...(STAND_IN ? ['turn.md'] : [])])
})

for (const [theme, width] of [
  ['light', 1480],
  ['light', 390],
  ['dark', 390],
  ['dark', 1480]
] as const) {
  test(`the choice of the points has no WCAG violations in ${theme} at ${width} px`, async () => {
    const { page } = launched
    await page.setViewportSize({ width: 1480, height: 920 })
    await setTheme(page, theme)
    await page.setViewportSize({ width, height: 920 })
    await page.getByRole('button', { name: 'Swap the points' }).click()
    await picker(page).scrollIntoViewIfNeeded()
    const result = await new AxeBuilder({ page }).include('.rv-range').withTags(TAGS).setLegacyMode().analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
    const shots = process.env.RANGE_SHOTS
    if (!shots) return
    fs.mkdirSync(shots, { recursive: true })
    await page.screenshot({ path: path.join(shots, `range-${theme}-${width}.png`) })
  })
}
