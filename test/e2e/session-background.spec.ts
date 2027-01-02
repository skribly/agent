/*
 * End-to-end check of the New session dialog on a temporary git repository, with a stand-in for Claude Code that only
 * writes down how it was started, so no model is called. The app reads the PATH of the login shell first, which could
 * name a real agent, so the spec gives it a shell that answers nothing and sends no message before the dialog shows the
 * version of the stand-in. Ctrl or Cmd+Enter starts a chat in the background and leaves
 * the dialog open with the same settings, an empty message and the next free branch. One message for two models makes
 * two sessions, each with its model, its branch and its folder. A session that did not start keeps its message, which
 * goes back into the form. The dialog with all of this open passes axe in every theme (without the cards of the agents,
 * which are dimmed when an agent is not installed) and has no sideways scroll in a narrow window.
 * SKRIBLY_E2E_SHOTS=<folder> saves screenshots of the dialog there.
 * Run: npm run build, then npm run test:e2e -- session-background
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eachSequential } from '../../src/main/sequential'
import { goTo, launchApp, setTheme, settle, THEMES, type Launched } from './helpers'

let launched: Launched
let temp = ''
let repo = ''

const VERSION = '9.9.9-stand-in'

interface Call {
  cwd: string
  args: string[]
}

const shot = async (page: Page, name: string): Promise<void> => {
  const folder = process.env.SKRIBLY_E2E_SHOTS
  if (folder) await page.screenshot({ path: path.join(folder, `${name}.png`) })
}

const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' })

const calls = (): Call[] => {
  const log = path.join(temp, 'agent.log')
  const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
  return lines.map((line) => JSON.parse(line) as Call).filter((call) => call.args.includes('-p'))
}

const callWith = (text: string) => calls().filter((call) => call.args.some((arg) => arg.includes(text)))

function standIn(): string {
  const bin = path.join(temp, 'bin')
  const script = path.join(temp, 'claude.mjs')
  fs.mkdirSync(bin)
  fs.writeFileSync(
    script,
    `import fs from 'node:fs'
fs.appendFileSync(${JSON.stringify(path.join(temp, 'agent.log'))}, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }) + '\\n')
if (process.argv.includes('--version')) console.log('${VERSION}')
else console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'Done', session_id: 's1' }))
`
  )
  if (process.platform === 'win32')
    fs.writeFileSync(path.join(bin, 'claude.cmd'), `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`)
  else
    fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, {
      mode: 0o755
    })
  fs.writeFileSync(path.join(bin, 'no-shell'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  return bin
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'New session' })
const message = (page: Page) => dialog(page).getByRole('textbox', { name: /^First message/ })
const branch = (page: Page) => dialog(page).getByRole('textbox', { name: /^Branch for the new worktree/ })
const rows = (page: Page) => page.locator('.ws-side .ag-row')
const list = (page: Page) =>
  page.getByRole('list', { name: 'Sessions started in the background' }).getByRole('listitem')

async function openDialog(page: Page): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: 'New session' }).first().click()
  await expect(dialog(page)).toBeVisible()
  const card = dialog(page).getByRole('button', { name: 'Claude Code' })
  await expect(card).toContainText(VERSION)
  await card.click()
  await dialog(page).getByText('Chat', { exact: true }).click()
}

async function several(page: Page, ...models: string[]): Promise<void> {
  await dialog(page).getByText('Send the same task to several agents').click()
  await dialog(page).locator('.several-agent summary').click()
  const box = (name: string) => dialog(page).locator('.several-models-list').getByText(name, { exact: false }).first()
  await box(models[0]).click()
  await box('Default').click()
  await eachSequential(models.slice(1), (name) => box(name).click())
}

async function newTree(page: Page, name: string): Promise<void> {
  await dialog(page)
    .getByRole('button', { name: /Working copy/ })
    .click()
  await page.getByRole('option', { name: '+ New worktree…' }).click()
  await branch(page).fill(name)
}

test.beforeAll(async () => {
  temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-background-')))
  repo = path.join(temp, 'demo')
  fs.mkdirSync(repo)
  git('init', '-q')
  const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false']
  git(...who, 'commit', '--allow-empty', '-qm', 'init')
  const bin = standIn()
  launched = await launchApp(
    (dir) => {
      const file = path.join(dir, 'settings.json')
      const settings = JSON.parse(fs.readFileSync(file, 'utf8')) as object
      fs.writeFileSync(file, JSON.stringify({ ...settings, worktreesDir: path.join(temp, 'trees') }))
      fs.writeFileSync(
        path.join(dir, 'projects.json'),
        JSON.stringify([
          { id: 'p1', name: 'demo', path: repo, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
        ])
      )
    },
    {
      PATH: [bin, process.env.PATH ?? ''].join(path.delimiter),
      SHELL: path.join(bin, 'no-shell'),
      HOME: temp,
      USERPROFILE: temp
    }
  )
  await goTo(launched.page, 'agents')
  await settle(launched.page, 300)
})

test.afterAll(async () => {
  await launched?.close()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
})

test('a session starts in the background and the dialog is ready for the next one', async () => {
  const { page } = launched
  await openDialog(page)
  await newTree(page, 'feature/basket')
  await message(page).fill('Count the basket')
  await message(page).press('ControlOrMeta+Enter')
  await expect(dialog(page)).toBeVisible()
  await expect(message(page)).toHaveValue('')
  await expect(message(page)).toBeFocused()
  await expect(branch(page)).toHaveValue('feature/basket-2')
  await expect(list(page)).toHaveText(/Claude Code\s*running\s*Count the basket/)

  await message(page).fill('Count the taxes')
  await message(page).press('Enter')
  await expect(dialog(page)).toBeHidden()
  await expect(rows(page)).toHaveCount(2)
  await expect.poll(() => callWith('Count the').length).toBe(2)
  expect(path.relative(temp, callWith('Count the basket')[0].cwd)).toBe(path.join('trees', 'demo', 'feature-basket'))
  expect(path.relative(temp, callWith('Count the taxes')[0].cwd)).toBe(path.join('trees', 'demo', 'feature-basket-2'))
})

test('one message goes to two models, each in its own session and worktree', async () => {
  const { page } = launched
  await openDialog(page)
  await several(page, 'Opus', 'Sonnet')
  await branch(page).fill('compare/basket')
  await expect(dialog(page).locator('.several-agent summary')).toHaveText(
    /Model: Opus, Sonnet\s*compare\/basket-opus, compare\/basket-sonnet/
  )
  await message(page).fill('Compare the baskets')
  await dialog(page).getByRole('button', { name: 'Run sessions: 2' }).click()
  await expect(dialog(page)).toBeHidden({ timeout: 20_000 })
  await expect(rows(page).filter({ hasText: 'Claude Code · Opus' })).toHaveCount(1)
  await expect(rows(page).filter({ hasText: 'Claude Code · Sonnet' })).toHaveCount(1)
  await expect.poll(() => callWith('Compare the baskets').length).toBe(2)
  const seen = callWith('Compare the baskets').map((call) => [
    call.args[call.args.indexOf('--model') + 1],
    path.relative(temp, call.cwd)
  ])
  expect(seen.toSorted()).toEqual([
    ['opus', path.join('trees', 'demo', 'compare-basket-opus')],
    ['sonnet', path.join('trees', 'demo', 'compare-basket-sonnet')]
  ])
  expect(git('branch', '--list', 'compare/*', '--format=%(refname:short)').trim().split('\n')).toEqual([
    'compare/basket-opus',
    'compare/basket-sonnet'
  ])
})

for (const theme of THEMES)
  test(`a session that did not start keeps its message, and the dialog passes axe (${theme})`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    await openDialog(page)
    await several(page, 'Opus')
    await branch(page).fill('not..valid')
    await message(page).fill(`Broken in ${theme}`)
    await dialog(page).getByRole('button', { name: 'Run in the background' }).click()
    await expect(list(page).last()).toHaveText(/Claude Code · Opus\s*did not start\s*Invalid branch name\./)
    await shot(page, `background-${theme}`)
    const report = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .exclude('.grid.cols-4')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .setLegacyMode()
      .analyze()
    expect(report.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
    await list(page).last().getByRole('button', { name: 'Edit' }).click()
    await expect(message(page)).toHaveValue(`Broken in ${theme}`)
    await expect(branch(page)).toHaveValue('not..valid')
    await expect(list(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toBeHidden()
  })

test('the dialog fits a narrow window', async () => {
  const { page } = launched
  await openDialog(page)
  await several(page, 'Opus')
  await branch(page).fill('feature/a-rather-long-branch-name-for-a-narrow-window')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot(page, 'background-390')
  const sideways = await dialog(page).evaluate((el) =>
    [el, ...el.querySelectorAll('*')]
      .filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflowX === 'auto')
      .map((x) => x.className)
  )
  expect(sideways).toEqual([])
  await page.keyboard.press('Escape')
})
