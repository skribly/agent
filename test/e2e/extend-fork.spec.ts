/*
 * The fork path in the built app (.docs/adr/0005-extension-runtime-and-review.md, "Fork path"). The source is a
 * temporary clone of this checkout whose `develop` is the commit under test, chosen through the open dialog (stubbed
 * to that folder). In "Extend the Agent" the person opens Deeper changes, makes the change `e2e-fork` (a worktree on
 * `fork/e2e-fork` in the app's data folder), builds it after the question that names what runs (the install and build
 * steps are the stand-in of test/fixtures/fork-build/stand-in.mjs, which links the checkout's node_modules and copies
 * its built app, so no download happens), starts the development build, which is the worktree's own Electron on a
 * data folder of its own (which fills once it runs), and stops it again. The change is removed after its question
 * and its branch stays in the source. The card passes axe. Nothing talks to GitHub.
 * Run: npm run build, then SKRIBLY_E2E_QUIET=1 npm run test:e2e -- extend-fork (on Linux without a display:
 * xvfb-run -a). It opens a second app window: the development build.
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openView, root } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

let tmp = ''
let source = ''

const git = (cwd: string, args: string[]): string => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

test.beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-fork-e2e-'))
  source = path.join(tmp, 'source')
  const head = git(root, ['rev-parse', 'HEAD'])
  git(tmp, ['clone', '--quiet', '--no-checkout', root, source])
  git(source, ['checkout', '--quiet', '-B', 'develop', head])
  spawnSync('git', ['update-ref', '-d', 'refs/remotes/origin/develop'], { cwd: source })
})

test.afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
})

test('starts the development build of a worktree and stops it', async () => {
  test.setTimeout(240_000)
  let data = ''
  const launched = await launchApp(
    (dir) => {
      data = dir
    },
    { SKRIBLY_E2E_FORK_BUILD: path.join(root, 'test', 'fixtures', 'fork-build', 'stand-in.mjs') }
  )
  try {
    const { app, page } = launched
    await openView(page, 'extend')
    await page.getByRole('button', { name: 'Deeper changes', exact: true }).click()
    const card = page.locator('section.ext-fork')
    await expect(card.getByRole('heading', { name: 'Deeper changes: a fork of the agent' })).toBeVisible()

    await app.evaluate(({ dialog: native }, folder) => {
      native.showOpenDialog = (async () => ({ canceled: false, filePaths: [folder] })) as typeof native.showOpenDialog
    }, source)
    await card.getByRole('button', { name: 'Point to your clone' }).click()
    await expect(card).toContainText(source)
    await expect(card).toContainText('Your clone')

    await card.getByLabel('Change name').fill('e2e-fork')
    await card.getByRole('button', { name: 'Create the worktree' }).click()
    const fork = card.locator('[data-fork="e2e-fork"]')
    await expect(fork).toContainText('fork/e2e-fork')
    await expect(fork).toContainText('Not built')
    const worktree = path.join(data, 'agent-fork', 'worktrees', 'e2e-fork')
    expect(git(worktree, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('fork/e2e-fork')

    const result = await new AxeBuilder({ page }).include('section.ext-fork').withTags(TAGS).setLegacyMode().analyze()
    const report = result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
    expect(report, report.join('\n')).toEqual([])

    await fork.getByRole('button', { name: 'Build', exact: true }).click()
    const question = page.getByRole('dialog', { name: 'Build the change e2e-fork?' })
    await expect(question).toContainText('npm ci && npm run build')
    await question.getByRole('button', { name: 'Build', exact: true }).click()
    await expect(fork).toContainText('Built', { timeout: 120_000 })
    expect(fs.existsSync(path.join(worktree, 'out', 'main', 'index.js'))).toBe(true)

    const devData = path.join(data, 'agent-fork', 'data', 'e2e-fork')
    await fork.getByRole('button', { name: 'Start the development build' }).click()
    await expect(fork).toContainText('Running', { timeout: 30_000 })
    await expect
      .poll(() => fs.existsSync(devData) && fs.readdirSync(devData).length > 0, { timeout: 60_000 })
      .toBe(true)

    await fork.getByRole('button', { name: 'Stop the development build' }).click()
    await expect(fork).not.toContainText('Running', { timeout: 30_000 })
    await expect(fork).toContainText('Built')
    await fork.getByText('Build and run log').click()
    await expect(fork).toContainText(/exit/)

    await fork.getByRole('button', { name: 'Remove the change e2e-fork' }).click()
    const remove = page.getByRole('dialog', { name: 'Remove the change e2e-fork?' })
    await remove.getByRole('button', { name: 'Remove the change', exact: true }).click()
    await expect(card).toContainText('No changes yet.')
    expect(fs.existsSync(worktree)).toBe(false)
    expect(git(source, ['branch', '--list', 'fork/e2e-fork'])).toContain('fork/e2e-fork')
  } finally {
    await launched.close()
  }
})
