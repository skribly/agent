/*
 * End-to-end check of the Agent work view on made-up Claude Code session files in a temporary CLAUDE_CONFIG_DIR and a
 * real git repository: the day lists the finished and the stopped session, a session opens on its timeline with the
 * file, the refusal and the commit, a kind of event can be hidden, a changed file opens in the Code view, two sessions
 * stand side by side, the day before is empty of them, and axe finds nothing in the light and dark themes. When
 * WORK_SHOTS names a folder, screenshots are saved there.
 * Run: npm run build, then npm run test:e2e -- work
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openView, setTheme, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
const midnight = new Date()
midnight.setHours(0, 0, 0, 0)
const START = Math.max(midnight.getTime(), Date.now() - 10 * 60_000)
let launched: Launched
let temp = ''
let repo = ''

const stamp = (seconds: number): string => new Date(START + seconds * 1000).toISOString()
const says = (at: number, text: string) => ({
  type: 'user',
  timestamp: stamp(at),
  cwd: repo,
  message: { role: 'user', content: text }
})
const agent = (at: number, content: unknown[]) => ({
  type: 'assistant',
  timestamp: stamp(at),
  cwd: repo,
  message: {
    id: `m${at}`,
    role: 'assistant',
    model: 'claude-opus-5-5',
    content,
    usage: { input_tokens: 100, output_tokens: 900, cache_creation_input_tokens: 0, cache_read_input_tokens: 9000 }
  }
})
const edits = (at: number, id: string, file: string) => [
  agent(at, [{ type: 'tool_use', id, name: 'Edit', input: { file_path: path.join(repo, file) } }]),
  {
    type: 'user',
    timestamp: stamp(at + 1),
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
    toolUseResult: { structuredPatch: [{ lines: ['+one', '+two', '-old'] }] }
  }
]

const write = (n: number, lines: unknown[]): void => {
  const folder = path.join(temp, 'claude', 'projects', '-work-demo')
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, `${ids[n]}.jsonl`), lines.map((l) => `${JSON.stringify(l)}\n`).join(''))
}

const git = (...args: string[]): void => {
  const date = stamp(5)
  execFileSync('git', args, {
    cwd: repo,
    stdio: 'ignore',
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
  })
}

const seed = (dir: string): void => {
  repo = path.join(temp, 'demo')
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
  fs.writeFileSync(path.join(repo, 'src', 'login.ts'), 'export const login = true\n')
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  git('add', '.')
  git('commit', '-q', '-m', 'fix: keep the cookie path')
  write(0, [
    says(0, 'Fix the login test'),
    ...edits(2, 'a', 'src/login.ts'),
    agent(4, [{ type: 'tool_use', id: 'b', name: 'Bash', input: { command: 'git push' } }]),
    {
      type: 'user',
      timestamp: stamp(5),
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'b',
            is_error: true,
            content: "The user doesn't want to proceed with this tool use."
          }
        ]
      }
    },
    agent(8, [{ type: 'text', text: 'The cookie had the **wrong path**.' }])
  ])
  write(1, [says(1, 'Rewrite the login'), ...edits(3, 'c', 'src/login.ts'), ...edits(6, 'd', 'src/session.ts')])
  const settings = path.join(dir, 'settings.json')
  const seeded = JSON.parse(fs.readFileSync(settings, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(
    settings,
    JSON.stringify({ ...seeded, historyConsent: { claude: true, codex: false, copilot: false } })
  )
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: repo, color: '#2563eb', addedAt: '2026-11-15T10:00:00Z', config: {} }
    ])
  )
}

test.beforeAll(async () => {
  temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-work-'))
  launched = await launchApp(seed, { CLAUDE_CONFIG_DIR: path.join(temp, 'claude') })
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(temp, { recursive: true, force: true })
})

const row = (page: Page, title: string) => page.locator('.work-row').filter({ hasText: title })
const events = (page: Page) => page.getByRole('list', { name: 'Session events' }).getByRole('listitem')

async function shot(page: Page, name: string): Promise<void> {
  const shots = process.env.WORK_SHOTS
  if (!shots) return
  fs.mkdirSync(shots, { recursive: true })
  await page.screenshot({ path: path.join(shots, `${name}.png`) })
}

async function violations(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page }).include('.work-view').withTags(TAGS).setLegacyMode().analyze()
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)
}

test('the day lists what finished and what stopped, with its sums', async () => {
  const { page } = launched
  await openView(page, 'work')
  await expect(page.getByRole('region', { name: 'Finished' })).toContainText('Fix the login test')
  await expect(page.getByRole('region', { name: 'Stopped midway' })).toContainText('Rewrite the login')
  await expect(page.locator('.work-totals')).toContainText('2 sessions')
  await expect(page.locator('.work-totals')).toContainText('2 changed files')
  await expect(page.locator('.work-totals')).toContainText('tokens')
})

test('a session opens on its timeline, a kind can be hidden and a file opens in Code', async () => {
  const { page } = launched
  await row(page, 'Fix the login test').getByRole('button').click()
  await expect(events(page)).toHaveCount(4)
  await expect(events(page).nth(0)).toContainText('Fix the login test')
  await expect(events(page).nth(1)).toContainText('src/login.ts')
  await expect(events(page).nth(1)).toContainText('+2')
  await expect(page.getByRole('list', { name: 'Session events' })).toContainText('fix: keep the cookie path')
  await expect(page.getByRole('list', { name: 'Session events' })).toContainText('git push')
  await expect(page.getByRole('region', { name: 'Last answer' })).toContainText('wrong path')
  await page.getByRole('button', { name: 'Approvals 1' }).click()
  await expect(events(page)).toHaveCount(3)
  await page.getByRole('searchbox', { name: 'Search the timeline' }).fill('login.ts')
  await expect(events(page)).toHaveCount(1)
  await events(page).getByRole('button', { name: 'src/login.ts' }).click()
  await expect(page.getByRole('tab', { name: /login\.ts/ })).toBeVisible()
})

test('two marked sessions stand side by side and can be closed again', async () => {
  const { page } = launched
  await openView(page, 'work')
  await row(page, 'Fix the login test').getByRole('checkbox').focus()
  await page.keyboard.press('Space')
  await expect(page.getByText('Mark one more session')).toBeVisible()
  await row(page, 'Rewrite the login').getByRole('checkbox').focus()
  await page.keyboard.press('Space')
  await expect(page.getByRole('region', { name: 'Session comparison' })).toBeFocused()
  await expect(page.getByRole('region', { name: 'In both sessions' })).toContainText('src/login.ts')
  await expect(page.getByRole('region', { name: 'Only in B' })).toContainText('src/session.ts')
  await expect(page.getByRole('row', { name: /Approvals/ })).toContainText('1 refusal')
  await expect(page.getByRole('row', { name: /Model/ })).toContainText('claude-opus-5-5')
})

for (const theme of ['light', 'dark'] as const) {
  test(`the comparison and the timeline have no WCAG violations in ${theme}`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    await expect(page.getByRole('region', { name: 'In both sessions' })).toBeVisible()
    expect(await violations(page)).toEqual([])
    await shot(page, `compare-${theme}`)
    await page.getByRole('button', { name: 'Close the comparison' }).click()
    await row(page, 'Fix the login test').getByRole('button').click()
    await expect(events(page)).toHaveCount(4)
    expect(await violations(page)).toEqual([])
    await shot(page, `timeline-${theme}`)
    await row(page, 'Fix the login test').getByRole('checkbox').focus()
    await page.keyboard.press('Space')
    await row(page, 'Rewrite the login').getByRole('checkbox').focus()
    await page.keyboard.press('Space')
  })
}

test('the day before does not hold the sessions of today', async () => {
  const { page } = launched
  await page.getByRole('button', { name: 'Close the comparison' }).click()
  await page.getByRole('button', { name: 'Previous day' }).click()
  await expect(page.getByText('No agent work on this day')).toBeVisible()
  await page.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(row(page, 'Fix the login test')).toBeVisible()
})
