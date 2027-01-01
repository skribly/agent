/*
 * End-to-end check of the pairs of worktrees that will conflict, on a real repository with two linked trees: one with
 * a commit, one with a change that is not committed yet, and a terminal in the second. The Worktrees view names the
 * pair and its file, marks both rows, passes axe in every theme and leads to the session by keyboard. After the change
 * is taken back and the list is refreshed, the pair is gone.
 * SKRIBLY_E2E_SHOTS=<folder> saves screenshots there. Run: npm run build, then npm run test:e2e -- worktree-conflicts
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openView, setTheme, THEMES, type Launched } from './helpers'

let launched: Launched
let temp = ''
let second = ''

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe'
  })

const seed = (data: string): void => {
  temp = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'skribly-conflicts-'))
  const repo = path.join(temp, 'shop')
  const first = path.join(temp, 'first')
  second = path.join(temp, 'second')
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  fs.writeFileSync(path.join(repo, 'price.txt'), 'net\n')
  git(repo, 'add', 'price.txt')
  git(repo, 'commit', '-q', '-m', 'Price')
  git(repo, 'worktree', 'add', '-q', '-b', 'feat/gross-price', first)
  git(repo, 'worktree', 'add', '-q', '-b', 'fix/price-label', second)
  fs.writeFileSync(path.join(first, 'price.txt'), 'gross\n')
  git(first, 'commit', '-q', '-a', '-m', 'Gross price')
  fs.writeFileSync(path.join(second, 'price.txt'), 'net price\n')
  const project = { id: 'p1', name: 'shop', path: repo, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
  fs.writeFileSync(path.join(data, 'projects.json'), JSON.stringify([project]))
}

const card = () => launched.page.getByRole('region', { name: 'These worktrees will conflict when they are merged' })

test.beforeAll(async () => {
  launched = await launchApp(seed)
  await launched.page.evaluate(
    (cwd) =>
      (window as unknown as { skribly: { invoke: (m: string, o: object) => Promise<unknown> } }).skribly.invoke(
        'termCreate',
        { kind: 'shell', cwd, title: 'Label' }
      ),
    second
  )
  await openView(launched.page, 'workspaces')
})

test.afterAll(async () => {
  await launched?.close()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
})

for (const theme of THEMES)
  test(`names the pair and its file, marks both rows and passes axe (${theme})`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    await expect(card()).toContainText('feat/gross-price')
    await expect(card()).toContainText('fix/price-label')
    await expect(
      card()
        .getByRole('listitem')
        .filter({ hasText: /^price\.txt$/ })
    ).toHaveCount(1)
    await expect(page.locator('[data-row]').filter({ hasText: 'Conflicts with fix/price-label' })).toHaveCount(1)
    await expect(page.locator('[data-row]').filter({ hasText: 'Conflicts with feat/gross-price' })).toHaveCount(1)
    const result = await new AxeBuilder({ page }).setLegacyMode().include('.main').analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
    const folder = process.env.SKRIBLY_E2E_SHOTS
    if (folder) await page.screenshot({ path: path.join(folder, `worktree-conflicts-${theme}.png`) })
  })

test('leads to the session, and the pair is gone once the change is taken back', async () => {
  const { page } = launched
  await card().getByRole('button', { name: 'Show session' }).press('Enter')
  await expect(page.locator('[data-pane]').filter({ hasText: 'Label' }).first()).toBeVisible()
  git(second, 'checkout', '-q', '--', 'price.txt')
  await openView(page, 'workspaces')
  await expect(page.getByText('No two worktrees will conflict with each other.')).toBeVisible()
  await expect(card()).toHaveCount(0)
  fs.writeFileSync(path.join(second, 'price.txt'), 'net price\n')
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(card()).toBeVisible()
})

test('probe', async () => {
  const { page } = launched
  await page.waitForTimeout(8000)
  console.log('PROBE text', (await page.locator('body').innerText()).slice(0, 3000))
  const ask = (m: string) =>
    page.evaluate((name) => (window as never as { skribly: { invoke: (m: string) => Promise<unknown> } }).skribly.invoke(name).catch((e) => String(e)), m)
  console.log('PROBE board', JSON.stringify(await ask('worktreeBoard'), null, 1))
  console.log('PROBE found', JSON.stringify(await ask('worktreeConflicts'), null, 1))
})
