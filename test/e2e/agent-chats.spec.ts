/*
 * End-to-end check of the agents' own chats in the agent panel, on made-up Claude Code session files in a temporary
 * CLAUDE_CONFIG_DIR and a stand-in claude command (macOS and Linux: it is a shell script). Every click is a real mouse
 * movement to the middle of the control, and the control has to be what lies there once a hint that covers it is gone. Checked: consent is given from the
 * list; chats stand under their projects with their names; a chat opens with its messages, and the next message goes on
 * in the same session; the same chat never opens twice and picks up what was said elsewhere; a chat in a folder that is
 * no project opens too; a remote chat is added by its link, gets a message and opens on claude.ai. axe runs over both
 * lists in the light and dark themes. When AGENT_CHATS_SHOTS names a folder, screenshots are saved there.
 * Run: npm run build, then npm run test:e2e -- agent-chats
 */
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, setTheme, type Launched } from './helpers'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const CLOUD_ID = 'session_01MadeUpChatForTheTest'
const idOf = (n: number): string => `${String(n).repeat(8)}-1111-4111-8111-111111111111`
const posix = process.platform !== 'win32'

let launched: Launched
let temp = ''
const at = (...parts: string[]): string => path.join(temp, ...parts)
const sessionPath = (n: number): string => at('claude', 'projects', '-made-up', `${idOf(n)}.jsonl`)

const SCRIPT = `#!/bin/sh
dir=$(dirname "$0")
case " $* " in
  *" agents --json "*) cat "$dir/live.json"; exit 0 ;;
  *" --cloud "*) printf '%s\\n' "$@" > "$dir/cloud-args"; cat > "$dir/cloud-text"; echo '{"ok":true}'; exit 0 ;;
  *" -p "*) ;;
  *) echo "9.9.9 (fake)"; exit 0 ;;
esac
printf '%s\\n' "$@" > "$dir/chat-args"
echo '{"type":"system","subtype":"init","session_id":"${idOf(1)}","model":"fake"}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"The answer in the same session."}]}}'
echo '{"type":"result","session_id":"${idOf(1)}"}'
`

const user = (text: string, cwd: string) => ({ type: 'user', message: { content: text }, cwd, gitBranch: 'develop' })
const agent = (text: string) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } })

const write = (n: number, lines: object[]): void => {
  fs.mkdirSync(path.dirname(sessionPath(n)), { recursive: true })
  fs.writeFileSync(sessionPath(n), lines.map((l) => `${JSON.stringify(l)}\n`).join(''))
  const when = new Date(Date.now() - n * 3600_000)
  fs.utimesSync(sessionPath(n), when, when)
}

const seed = (dir: string): void => {
  for (const folder of ['demo', 'other-folder', 'bin']) fs.mkdirSync(at(folder))
  write(1, [
    user('Please look at the timetable, it is off by one hour', at('demo')),
    agent('The time zone was missing.'),
    { type: 'ai-title', aiTitle: 'Fix the timetable' }
  ])
  write(2, [user('Write the release notes', at('demo')), agent('The notes are ready.')])
  write(3, [user('Sketch a new logo page', at('other-folder')), agent('Here is the page.')])
  fs.writeFileSync(at('bin', 'claude'), SCRIPT, { mode: 0o755 })
  fs.writeFileSync(at('bin', 'silent-shell'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  fs.writeFileSync(
    at('bin', 'live.json'),
    JSON.stringify([{ sessionId: idOf(2), status: 'idle', kind: 'interactive' }])
  )
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: at('demo'), color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
}

test.beforeAll(async () => {
  temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-agent-chats-'))
  launched = await launchApp(seed, {
    CLAUDE_CONFIG_DIR: at('claude'),
    PATH: [at('bin'), process.env.PATH ?? ''].join(path.delimiter),
    ...(posix ? { SHELL: at('bin', 'silent-shell') } : {})
  })
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await mouse(page.getByRole('button', { name: 'Agent panel' }))
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(temp, { recursive: true, force: true })
})

async function mouse(target: Locator): Promise<void> {
  const page = target.page()
  await expect(target).toBeVisible()
  await expect(target).toBeEnabled()
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  if (!box) throw new Error('The control has no box.')
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y, { steps: 8 })
  const free = () => target.evaluate((el, [px, py]) => el.contains(document.elementFromPoint(px, py)), [x, y])
  await expect.poll(free, { timeout: 5000 }).toBe(true)
  await page.mouse.down()
  await page.mouse.up()
}

const dock = (page: Page) => page.locator('.dock')
const list = (page: Page) => page.getByRole('region', { name: 'Agent chats' })
const row = (page: Page, title: string) => list(page).locator('.agent-chat').filter({ hasText: title })
const button = (page: Page, name: string | RegExp) => dock(page).getByRole('button', { name, exact: true })

async function openList(page: Page): Promise<void> {
  await mouse(button(page, 'Chats of Claude Code and other agents'))
  await expect(list(page)).toBeVisible()
  await expect(page.getByRole('tooltip')).toHaveCount(0)
}

async function checkTheme(page: Page, name: string, theme: 'light' | 'dark'): Promise<void> {
  await setTheme(page, theme)
  const result = await new AxeBuilder({ page }).withTags(TAGS).include('.dock').setLegacyMode().analyze()
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
  const shots = process.env.AGENT_CHATS_SHOTS
  if (!shots) return
  fs.mkdirSync(shots, { recursive: true })
  await page.screenshot({ path: path.join(shots, `${name}-${theme}.png`) })
}

async function checkLook(page: Page, name: string): Promise<void> {
  await checkTheme(page, name, 'light')
  await checkTheme(page, name, 'dark')
}

test('the list asks for consent and then shows the chats under their projects', async () => {
  const { page } = launched
  await openList(page)
  await expect(list(page).locator('.agent-chat')).toHaveCount(0)
  test.skip(!posix, 'The stand-in claude is a shell script, and the consent is offered for an installed agent')
  await mouse(button(page, 'Allow: Claude Code'))
  await expect(row(page, 'Fix the timetable')).toBeVisible()
  await expect(row(page, 'Write the release notes')).toContainText('open in Claude Code')
  await expect(row(page, 'Sketch a new logo page')).toHaveCount(0)
  await mouse(button(page, 'Show earlier messages'))
  await expect(button(page, 'Show earlier messages')).toHaveCount(0)
  await mouse(button(page, /^other-folder/))
  await expect(row(page, 'Sketch a new logo page')).toBeVisible()
  await checkLook(page, 'local')
})

test('a chat opens with its messages and goes on in the same session', async () => {
  test.skip(!posix, 'The stand-in claude is a shell script')
  const { page } = launched
  await mouse(row(page, 'Fix the timetable'))
  await expect(list(page)).toHaveCount(0)
  await expect(dock(page).getByText('The time zone was missing.')).toBeVisible()
  const composer = dock(page).locator('textarea').last()
  await mouse(composer)
  await page.keyboard.type('Add a test for it')
  await page.keyboard.press('Enter')
  await expect(dock(page).getByText('The answer in the same session.')).toBeVisible()
  const args = fs.readFileSync(at('bin', 'chat-args'), 'utf8').split('\n')
  expect(args[args.indexOf('--resume') + 1]).toBe(idOf(1))
  expect(args).not.toContain('--fork-session')
  await page.screenshot({ path: path.join(process.env.AGENT_CHATS_SHOTS || temp, 'chat.png') })
})

test('the same chat opens once and shows what was said in Claude Code meanwhile', async () => {
  test.skip(!posix, 'The stand-in claude is a shell script')
  const { page } = launched
  fs.appendFileSync(
    sessionPath(1),
    [
      user('Add a test for it', at('demo')),
      agent('The answer in the same session.'),
      user('And one for the night line', at('demo')),
      agent('The night line has a test now.')
    ]
      .map((l) => `${JSON.stringify(l)}\n`)
      .join('')
  )
  await openList(page)
  await mouse(row(page, 'Fix the timetable'))
  await expect(dock(page).getByText('The night line has a test now.')).toBeVisible()
  await expect(dock(page).getByText('The answer in the same session.')).toHaveCount(1)
  await mouse(button(page, 'Conversations in this project'))
  const entry = page.locator('.tb-item').filter({ hasText: 'Fix the timetable' })
  await expect(entry).toHaveCount(1)
  await mouse(entry.locator('.tb-row'))
})

test('a chat that is open in Claude Code says so, and one outside the projects opens too', async () => {
  test.skip(!posix, 'The stand-in claude is a shell script')
  const { page } = launched
  await openList(page)
  await mouse(row(page, 'Write the release notes'))
  await expect(dock(page).getByText('This chat is open in Claude Code right now.')).toBeVisible()
  await openList(page)
  await mouse(list(page).getByRole('textbox', { name: 'Search for a chat or a project' }))
  await page.keyboard.type('logo')
  await expect(list(page).locator('.agent-chat')).toHaveCount(1)
  await mouse(row(page, 'Sketch a new logo page'))
  await expect(dock(page).getByText('Here is the page.')).toBeVisible()
  await mouse(button(page, 'Conversations in this project'))
  const entry = page.locator('.tb-item').filter({ hasText: 'Sketch a new logo page' })
  await expect(entry).toContainText('other-folder')
  await mouse(entry.locator('.tb-row'))
})

test('a remote chat is added by its link, gets a message and opens on claude.ai', async () => {
  const { app, page } = launched
  if (!(await list(page).isVisible())) await openList(page)
  await mouse(list(page).getByText('Remote', { exact: true }))
  const link = list(page).getByRole('textbox', { name: 'Link or id of the chat' })
  await mouse(link)
  await page.keyboard.type('https://example.com/code/abc')
  await mouse(button(page, 'Add chat'))
  await expect(list(page).getByRole('alert')).toBeVisible()
  await link.fill('')
  await mouse(link)
  await page.keyboard.type(`https://claude.ai/code/${CLOUD_ID}?from=cli`)
  await mouse(list(page).getByRole('textbox', { name: 'Chat name' }))
  await page.keyboard.type('Night build')
  await mouse(button(page, 'Add chat'))
  await expect(list(page).getByText('Night build')).toBeVisible()
  await checkLook(page, 'cloud')

  await app.evaluate(({ shell }) => {
    const opened: string[] = []
    Object.assign(globalThis, { opened })
    shell.openExternal = async (url) => void opened.push(url)
  })
  await mouse(button(page, 'Open on claude.ai: Night build'))
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened))
    .toEqual([`https://claude.ai/code/${CLOUD_ID}`])

  if (!posix) return
  const message = list(page).getByRole('textbox', { name: 'Message to the chat Night build' })
  await mouse(message)
  await page.keyboard.type('Please stop after the tests')
  await mouse(button(page, 'Send to the chat Night build'))
  await expect(message).toHaveValue('')
  expect(fs.readFileSync(at('bin', 'cloud-text'), 'utf8')).toBe('Please stop after the tests')
  expect(fs.readFileSync(at('bin', 'cloud-args'), 'utf8').split('\n')).toEqual([
    '-p',
    '--cloud',
    CLOUD_ID,
    '--output-format',
    'json',
    ''
  ])
})
