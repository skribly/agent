/*
 * End-to-end check of the checked-in worktree actions in the project settings of the built app, on a seeded project
 * whose folder holds `.skribly/actions.json`. The settings list the setup and tidy-up commands and say they will not
 * run yet; trusting them and saving keeps the exact commands in the project config, and revoking the trust and saving
 * removes them again. The card of the current project may already be open, and the commands show only once the
 * project's worktree pool has been read, so the test opens the card only when it is closed and then waits for them.
 * Run: npm run build, then npm run test:e2e -- worktree-actions
 */

import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openView, type Launched } from './helpers'

let launched: Launched
let project = ''
let data = ''

const seed = (dir: string): void => {
  data = dir
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-actions-'))
  fs.mkdirSync(path.join(project, '.skribly'))
  fs.writeFileSync(
    path.join(project, '.skribly', 'actions.json'),
    JSON.stringify({ setup: 'npm ci', settle: 'git clean -n' })
  )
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

const trusted = (): unknown => {
  const list = JSON.parse(fs.readFileSync(path.join(data, 'projects.json'), 'utf8')) as {
    config: { actionsTrusted?: string }
  }[]
  return list[0]?.config.actionsTrusted
}

test('checked-in actions wait for trust, and the trust can be revoked', async () => {
  const { page } = launched
  await openView(page, 'settings')
  await page.locator('button[aria-labelledby^="sec-projects-label"]').click()
  const card = page.locator('.card').filter({ hasText: 'demo' }).first()
  const configure = card.getByRole('button', { name: 'Configure', exact: true })
  await expect(configure.or(card.getByRole('button', { name: 'Collapse', exact: true }))).toBeVisible()
  if (await configure.isVisible()) await configure.click()
  await card.getByRole('tab', { name: 'Git and worktrees', exact: true }).click()
  await expect(card.getByText('Actions from the repository (.skribly/actions.json)')).toBeVisible()
  await expect(card.locator('code').filter({ hasText: 'npm ci' })).toBeVisible()
  await expect(card.locator('code').filter({ hasText: 'git clean -n' })).toBeVisible()
  await expect(card.getByText('They will not run until you trust them.', { exact: false })).toBeVisible()
  await card.getByRole('button', { name: 'Trust these commands' }).click()
  await expect(card.getByText('You trust these commands.')).toBeVisible()
  await card.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(trusted).toBe(JSON.stringify(['npm ci', 'git clean -n']))
  await card.getByRole('button', { name: 'Revoke trust' }).click()
  await expect(card.getByRole('button', { name: 'Trust these commands' })).toBeVisible()
  await card.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(trusted).toBeUndefined()
})
