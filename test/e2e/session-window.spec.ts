/*
 * End-to-end check of a session in its own window (npm run build, then npm run test:e2e -- session-window). A shell
 * session of a small repository opens in a second window: the main window stops drawing its terminal and says where it
 * is, the new window runs a command, lists the changed file and shows its diff, has no axe violation, and closing it
 * brings the terminal back with its output. The text of a terminal keeps a distance from the edges of its panel, and
 * the shell is told the size that is left inside.
 */
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, settle, type Launched } from './helpers'

let run: Launched
let repo: string

test.beforeAll(async () => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-e2e-window-'))
  fs.writeFileSync(path.join(repo, 'README.md'), '# Demo\n')
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' })
  git('init', '-q')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'init')
  fs.writeFileSync(path.join(repo, 'README.md'), '# Demo\n\nchanged\n')
  run = await launchApp()
  await run.page.evaluate(async (dir) => {
    const { skribly } = window as unknown as {
      skribly: { invoke: (m: string, a?: unknown) => Promise<{ id: string }> }
    }
    const project = await skribly.invoke('projectAdd', dir)
    await skribly.invoke('termCreate', { kind: 'shell', cwd: dir, projectId: project.id, title: 'demo' })
  }, repo)
  await run.page.reload()
  await run.page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
  await settle(run.page, 300)
  await goTo(run.page, 'agents')
})

test.afterAll(async () => {
  await run?.close()
  fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5 })
})

test('opens a session in its own window and brings it back', async () => {
  const { app, page } = run
  await page
    .locator('.ag-row')
    .first()
    .click({ position: { x: 14, y: 10 } })
  await expect(page.locator('.xterm')).toBeVisible()
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: 'Open in its own window' }).click()
  const own = await opened
  await expect(own.locator('.xterm')).toBeVisible()
  await expect(page.locator('.xterm')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Bring it back here' })).toBeVisible()

  await own.locator('.xterm').click()
  await own.keyboard.type('echo from-$((40+2))-window')
  await own.keyboard.press('Enter')
  await expect(own.locator('.xterm-rows')).toContainText('from-42-window')

  await own.getByRole('button', { name: 'README.md' }).click()
  await expect(own.locator('.monaco-diff-editor')).toContainText('changed')
  const report = await new AxeBuilder({ page: own })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .exclude('.monaco-diff-editor')
    .setLegacyMode()
    .analyze()
  expect(report.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
  await own.getByRole('button', { name: 'Back to the session' }).click()
  await expect(own.locator('.xterm-rows')).toContainText('from-42-window')

  const closed = own.waitForEvent('close')
  await own.getByRole('button', { name: 'Move back to the main window' }).click()
  await closed
  await expect(page.locator('.xterm-rows')).toContainText('from-42-window')
})

test('keeps the text of a terminal away from the edges of its panel', async () => {
  const { page } = run
  const room = () =>
    page
      .locator('.term-host')
      .first()
      .evaluate((host) => {
        const outer = host.getBoundingClientRect()
        const inner = (host.querySelector('.xterm-screen') ?? host).getBoundingClientRect()
        const rows = host.querySelectorAll('.xterm-rows > div').length
        return {
          left: inner.left - outer.left,
          top: inner.top - outer.top,
          right: outer.right - inner.right,
          bottom: outer.bottom - inner.bottom,
          rows,
          line: inner.height / rows
        }
      })
  await expect.poll(async () => (await room()).right).toBeGreaterThanOrEqual(16)
  const found = await room()
  expect(found.left).toBe(16)
  expect(found.top).toBe(12)
  expect(found.bottom).toBeGreaterThanOrEqual(12)
  expect(found.bottom).toBeLessThan(12 + found.line + 1)

  await page.locator('.xterm').first().click()
  await page.keyboard.type('stty size | tr " " x')
  await page.keyboard.press('Enter')
  await expect(page.locator('.xterm-rows').first()).toContainText(new RegExp(`(^|\\D)${found.rows}x\\d+`))
})
