/*
 * End-to-end check of the tabs of the Code view in the built app, on a seeded git project with one commit that renames
 * and changes a file: a diff opened from the history and closed comes back with Ctrl or Command+Shift+T as the diff of
 * the same commit, not as the review page.
 * Run: npm run build, then npm run test:e2e -- code-tabs
 */

import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openView, type Launched } from './helpers'

let launched: Launched
let project = ''

const git = (...args: string[]): string =>
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    {
      cwd: project,
      encoding: 'utf8'
    }
  ).trim()

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-code-tabs-'))
  git('init', '-q')
  fs.writeFileSync(path.join(project, 'old.txt'), 'one\ntwo\nthree\nfour\n')
  git('add', '.')
  git('commit', '-q', '-m', 'first')
  git('mv', 'old.txt', 'new.txt')
  fs.writeFileSync(path.join(project, 'new.txt'), 'one\ntwo\nthree\nchanged\n')
  git('commit', '-q', '-a', '-m', 'rename and change')
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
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

test('a closed commit diff reopens as the diff of that commit', async () => {
  const { page } = launched
  await openView(page, 'code')
  await page.getByRole('radio', { name: 'History', exact: true }).click()
  await page.getByText('rename and change', { exact: true }).first().click()
  await page.getByRole('button', { name: 'renamed new.txt' }).click()

  const tabs = page.getByRole('tablist', { name: 'Open files' })
  const name = `new.txt (${git('rev-parse', 'HEAD').slice(0, 7)})`
  const tab = tabs.getByRole('tab', { name })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.monaco-diff-editor').getByText('changed')).toBeVisible()

  await tab.getByRole('button', { name: `Close ${name}` }).click()
  await expect(tab).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+Shift+T')
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.getByRole('tab', { name: 'Review changes' })).toHaveCount(0)
  await expect(page.locator('.monaco-diff-editor').getByText('four')).toBeVisible()
  await expect(page.locator('.monaco-diff-editor').getByText('changed')).toBeVisible()
})
