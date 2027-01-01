/*
 * End-to-end check of "Send for review" in the agent panel of the built app, on a seeded git repository with no
 * remote and a saved chat, so no agent and no forge are involved. On the base branch the dialog lists the steps, says
 * why it cannot run and keeps "Confirm and send" disabled; on a topic branch with an uncommitted file it still refuses
 * because there is no origin. Cancel closes the dialog and nothing was committed. axe finds nothing in the dialog.
 * Run: npm run build, then npm run test:e2e -- ship-session
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { composerMenu, launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

const git = (...args: string[]): string =>
  execFileSync('git', args, {
    cwd: project,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'e2e',
      GIT_AUTHOR_EMAIL: 'e2e@example.com',
      GIT_COMMITTER_NAME: 'e2e',
      GIT_COMMITTER_EMAIL: 'e2e@example.com'
    }
  })

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-ship-'))
  git('init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(project, 'README.md'), '# demo\n')
  git('add', 'README.md')
  git('commit', '-q', '-m', 'first')
  fs.writeFileSync(path.join(project, 'list.js'), 'export const total = 1\n')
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
        id: 'chat-ship',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Stop times',
        allowEdits: true,
        busy: false,
        messages: [
          { role: 'user', text: 'Add the stop time' },
          { role: 'agent', text: 'Added list.js.' }
        ],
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

async function openShip(page: Page) {
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await (await composerMenu(page)).getByRole('menuitem', { name: 'Send for review' }).click()
  const dialog = page.getByRole('dialog', { name: 'Send for review' })
  await expect(dialog).toBeVisible()
  return dialog
}

test('on the base branch the dialog refuses and runs nothing', async () => {
  const { page } = launched
  const dialog = await openShip(page)
  await expect(dialog).toContainText('Commit all changes')
  await expect(dialog).toContainText('You are on the base branch — switch to a topic branch.')
  await expect(dialog.getByRole('button', { name: 'Confirm and send' })).toBeDisabled()
  const results = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .setLegacyMode()
    .analyze()
  expect(results.violations.map((v) => v.id)).toEqual([])
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  expect(git('rev-list', '--count', 'HEAD').trim()).toBe('1')
})

test('on a topic branch without an origin it still refuses', async () => {
  const { page } = launched
  git('switch', '-q', '-c', 'feat/list')
  const dialog = await openShip(page)
  await expect(dialog).not.toContainText('You are on the base branch')
  await expect(dialog).toContainText('The repository has no origin on GitHub or GitLab.')
  await expect(dialog.getByRole('button', { name: 'Confirm and send' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  expect(git('status', '--porcelain').trim()).toBe('?? list.js')
})
