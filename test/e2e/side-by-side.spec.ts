/*
 * End-to-end check, on macOS and Linux, of the way of a person who lets Claude Code, Cursor and Antigravity do one task
 * at the same time. The three agents are shell scripts that write a file, so no account is needed. In the New session
 * dialog the installed agents stand first, a click on a card adds the agent, the dialog says what is still missing, and
 * the branch is named after the message. A chat that ends in a pane nobody looks at is shown as done and waits in the
 * inbox until it is opened or marked as seen; one that failed says so; the pane lists the files its agent changed, and the branch does not count as merged.
 * SKRIBLY_E2E_SHOTS=<folder> saves screenshots there.
 * Run: npm run build, then npm run test:e2e -- side-by-side
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eachSequential } from '../../src/main/sequential'
import { goTo, launchApp, settle } from './helpers'

const script = (name: string, answer: string[]) => `#!/bin/sh
case " $* " in *" -p "*) ;; *) echo 9.9.9; exit 0 ;; esac
sleep 1
echo work > ${name}.txt
cat <<'EOF'
${answer.join('\n')}
EOF
`
const assistant = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'File added.' }] } })
const claudeLike = [assistant, JSON.stringify({ type: 'result', session_id: 's1' })]
const agyFails = [
  JSON.stringify({ event: 'init', conversation_id: 'c1' }),
  JSON.stringify({ event: 'result', result: { status: 'ERROR', error: { message: 'Quota reached' } } })
]
const AGENTS = { claude: claudeLike, 'cursor-agent': claudeLike, agy: agyFails }

const shot = async (page: Page, name: string): Promise<void> => {
  const folder = process.env.SKRIBLY_E2E_SHOTS
  if (folder) await page.screenshot({ path: path.join(folder, `${name}.png`) })
}

const axe = async (page: Page, where: string): Promise<string[]> => {
  const report = await new AxeBuilder({ page })
    .include(where)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .setLegacyMode()
    .analyze()
  return report.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)
}

test('three agents get one task, and their results are easy to find', async () => {
  test.skip(process.platform === 'win32', 'The stand-in agents are shell scripts.')
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-side-by-side-')))
  const bin = path.join(temp, 'bin')
  const repo = path.join(temp, 'demo')
  fs.mkdirSync(bin)
  fs.mkdirSync(repo)
  for (const [name, answer] of Object.entries(AGENTS))
    fs.writeFileSync(path.join(bin, name), script(name, answer), { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'no-shell'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false']
  git(...who, 'commit', '--allow-empty', '-qm', 'init')
  const project = { id: 'p1', name: 'demo', path: repo, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
  const { page, close } = await launchApp(
    (dir) => {
      const file = path.join(dir, 'settings.json')
      const settings = JSON.parse(fs.readFileSync(file, 'utf8')) as object
      fs.writeFileSync(file, JSON.stringify({ ...settings, worktreesDir: path.join(temp, 'trees') }))
      fs.writeFileSync(path.join(dir, 'projects.json'), JSON.stringify([project]))
    },
    {
      PATH: [bin, process.env.PATH ?? ''].join(path.delimiter),
      SHELL: path.join(bin, 'no-shell'),
      HOME: temp
    }
  )
  const dialog = page.getByRole('dialog', { name: 'New session' })
  const card = (name: string) => dialog.locator('.start-agents').getByRole('button', { name })
  const run = dialog.getByRole('button', { name: /^Run( sessions: \d)?$/ })
  const rows = page.locator('.ws-side .ag-row')
  try {
    await goTo(page, 'agents')
    await settle(page, 300)
    await page.getByRole('main').getByRole('button', { name: 'New session' }).first().click()
    await expect(card('Antigravity CLI')).toContainText('9.9.9')
    await expect(card('Goose')).toBeHidden()

    await dialog.getByText('Chat', { exact: true }).click()
    await dialog.getByText('Send the same task to several agents').click()
    await expect(card('Claude Code')).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog).toContainText('Write the message for the agents.')
    await card('Claude Code').click()
    await expect(dialog).toContainText('Choose the agents that get the message.')
    await expect(run).toBeDisabled()
    await eachSequential(['Claude Code', 'Cursor Agent', 'Antigravity CLI'], async (name) => {
      await card(name).click()
      await expect(card(name)).toHaveAttribute('aria-pressed', 'true')
    })
    await card('Terminal').click()
    await card('Cursor Agent').click()
    await expect(card('Cursor Agent')).toHaveAttribute('aria-pressed', 'true')
    await expect(run).toHaveText(/3/)

    const claude = dialog.locator('.several-agent', { hasText: 'Claude Code' })
    await claude.locator('summary').click()
    await claude.getByRole('textbox', { name: 'Another model' }).fill('claude-typo-9')
    await claude.getByRole('button', { name: 'Add a model' }).click()
    await expect(run).toHaveText(/4/)
    await claude.getByText('claude-typo-9', { exact: true }).click()
    await expect(run).toHaveText(/3/)
    await claude.locator('summary').click()

    await dialog.getByRole('textbox', { name: /^First message/ }).fill('Add a file, please')
    await expect(dialog.locator('.several-agent')).toHaveText([
      /agents\/add-a-file-claude/,
      /agents\/add-a-file-cursor/,
      /agents\/add-a-file-antigravity/
    ])
    await shot(page, 'side-by-side-dialog')
    expect(await axe(page, '[role="dialog"]')).toEqual([])

    await run.click()
    await expect(dialog).toBeHidden({ timeout: 20_000 })
    await expect(rows).toHaveCount(3)
    await expect(rows.filter({ hasText: 'done' })).toHaveCount(1)
    await expect(rows.filter({ hasText: 'Antigravity' })).toContainText('ended with an error')
    await expect(rows.filter({ hasText: 'Claude Code' })).toContainText('ready')
    await shot(page, 'side-by-side-done')

    await page.keyboard.press('Control+b')
    await page.keyboard.press('i')
    const inbox = page.getByRole('list', { name: 'Chats with a new answer' })
    await expect(inbox.getByRole('listitem')).toHaveCount(2)
    await shot(page, 'side-by-side-inbox')
    expect(await axe(page, '.inbox')).toEqual([])
    await expect(inbox.getByRole('listitem').first().locator('.inbox-open')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(inbox.getByRole('listitem').nth(1).locator('.inbox-open')).toBeFocused()
    await inbox.getByRole('button', { name: /^Mark as seen: Antigravity/ }).click()
    await expect(inbox.getByRole('listitem')).toHaveCount(1)
    await inbox.locator('.inbox-open').click()
    await expect(rows.filter({ hasText: 'Cursor Agent' })).toContainText('ready')
    await expect(rows.filter({ hasText: 'done' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Show the changes beside the pane' }).click()
    await expect(page.getByRole('complementary', { name: 'Changes in this pane' })).toContainText('cursor-agent.txt')
    await shot(page, 'side-by-side-changes')

    await goTo(page, 'worktrees')
    await expect(page.getByText('1 change', { exact: true })).toHaveCount(3)
    await expect(page.getByText('Merged into main')).toHaveCount(0)
  } finally {
    await close()
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
  }
})
