/*
 * End-to-end check of the warnings about agent sessions, with a stand-in for Claude Code that runs in real terminals,
 * draws the working screen and writes its own session file, so no model is called and nothing of the person is read.
 * The file has the id the app started the stand-in with and appears with the first message, so each session belongs to
 * its own terminal also when the second one speaks first.
 * Two sessions that change one file warn each other with a way to the other one, pass axe in every theme and are put
 * away together. A command that keeps failing shows a message while the session is not on the screen, and Stop the
 * agent sends Esc to that agent only and leaves its session open. Stop every agent asks first with a list of those
 * that work, passes axe in every theme, ends their turns and leaves the sessions open.
 * The app gets a shell without the person's profile, where a real claude may come first in the PATH.
 * The stand-in takes what is typed: "edit <file>" and "fail <command>" start a turn that lasts until "end" or Esc.
 * SKRIBLY_E2E_SHOTS=<folder> saves screenshots there. Run: npm run build, then npm run test:e2e -- session-warnings
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, setTheme, settle, THEMES, type Launched } from './helpers'

let launched: Launched
let temp = ''
const ids: string[] = []

const AGENT = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
if (!process.stdin.isTTY) { console.log('9.9.9 (fake)'); process.exit(0) }
const cwd = fs.realpathSync(process.cwd())
const dir = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
const file = path.join(dir, process.argv[process.argv.indexOf('--session-id') + 1] + '.jsonl')
let calls = 0
let working = 0
const write = (type, content) =>
  fs.appendFileSync(file, JSON.stringify({ type, timestamp: new Date().toISOString(), message: { content: [content] } }) + '\\n')
const use = (name, input, failed) => {
  const id = 'call-' + ++calls
  console.log('\\r● ' + name + '(' + Object.values(input)[0] + ')')
  write('assistant', { type: 'tool_use', id, name, input })
  write('user', { type: 'tool_result', tool_use_id: id, content: failed ? 'Exit code 1' : 'ok', is_error: failed })
}
const stop = (text) => {
  clearInterval(working)
  working = 0
  console.log('\\x1b[2J\\x1b[H' + text + '\\r\\n\\r\\n> ')
}
const start = () => {
  clearInterval(working)
  console.log('\\x1b[2J\\x1b[H')
  let second = 0
  working = setInterval(() => process.stdout.write('\\r* Working… (' + ++second + 's · esc to interrupt)'), 500)
}
fs.mkdirSync(dir, { recursive: true })
process.stdin.setRawMode(true)
let typed = ''
process.stdin.on('data', (data) => {
  if (String(data) === '\\x1b') return stop('Interrupted by the person')
  typed += data
  if (!typed.endsWith('\\r')) return
  const [name, ...rest] = typed.trim().split(' ')
  typed = ''
  if (name === 'end') return stop('Done')
  start()
  write('user', { type: 'text', text: process.env.SKRIBLY_TERMINAL })
  if (name === 'edit') use('Edit', { file_path: path.join(cwd, rest.join(' ')) }, false)
  else for (let i = 0; i < 3; i += 1) use('Bash', { command: rest.join(' ') }, true)
})
stop('Ready')
`

const invoke = (page: Page, method: string, ...args: unknown[]): Promise<unknown> =>
  page.evaluate(
    ([name, rest]) =>
      (window as unknown as { skribly: { invoke: (m: string, ...a: unknown[]) => Promise<unknown> } }).skribly.invoke(
        name as string,
        ...(rest as unknown[])
      ),
    [method, args] as const
  )

const type = (id: string, text: string): Promise<unknown> => invoke(launched.page, 'termWrite', id, `${text}\r`)

const sessions = async (): Promise<{ id: string; status: string; agentSession?: string }[]> =>
  (await invoke(launched.page, 'termList')) as { id: string; status: string; agentSession?: string }[]

const status = async (id: string): Promise<string | undefined> => (await sessions()).find((s) => s.id === id)?.status

const shot = async (name: string): Promise<void> => {
  const folder = process.env.SKRIBLY_E2E_SHOTS
  if (folder) await launched.page.screenshot({ path: path.join(folder, `${name}.png`) })
}

const pane = (id: string) => launched.page.locator(`[data-pane="${id}"]`)
const sameFiles = (id: string) =>
  pane(id).getByRole('group', { name: 'Another session is changing the same files right now' })
const failing = (id: string) => pane(id).getByRole('group', { name: 'The agent keeps repeating a command that fails' })

test.describe.configure({ mode: 'serial' })
test.skip(process.platform === 'win32', 'the stand-in agent is a script with a first line for sh')

test.beforeAll(async () => {
  temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-warnings-'))
  const repo = path.join(temp, 'repo')
  const bin = path.join(temp, 'bin')
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, 'claude'), AGENT, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'plain-shell'), '#!/bin/sh\n[ "$1" = -ilc ] && exit 0\nexec /bin/sh\n', {
    mode: 0o755
  })
  launched = await launchApp(undefined, {
    PATH: [bin, path.dirname(process.execPath), process.env.PATH ?? ''].join(path.delimiter),
    SHELL: path.join(bin, 'plain-shell'),
    CLAUDE_CONFIG_DIR: path.join(temp, 'claude')
  })
  const { page } = launched
  await invoke(page, 'settingsSet', { historyConsent: { claude: true, codex: false, copilot: false } })
  await invoke(page, 'agentsDetect', true)
  const open = async (title: string): Promise<string> =>
    ((await invoke(page, 'termCreate', { kind: 'claude', cwd: repo, title })) as { id: string }).id
  ids.push(await open('First'), await open('Second'))
  await page.reload()
  await page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
  await settle(page, 300)
  await goTo(page, 'agents')
  await expect
    .poll(async () => (await sessions()).filter((s) => s.status === 'idle').length, { timeout: 30_000 })
    .toBe(2)
})

test.afterAll(async () => {
  await launched?.close()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
})

test('two sessions that change one file warn each other', async () => {
  test.setTimeout(60_000)
  const { page } = launched
  const [first, second] = ids
  await type(second, 'edit src/shared.ts')
  await type(first, 'edit src/shared.ts')
  await expect(sameFiles(first)).toContainText('src/shared.ts', { timeout: 30_000 })
  await expect(sameFiles(first)).toContainText('Also changed by: Second')
  await expect(sameFiles(second)).toContainText('Also changed by: First')
  await expect(page.locator('.session-warning-mark')).toHaveCount(2)
})

test('each session belongs to the terminal it was started in', async () => {
  const folder = path.join(temp, 'claude', 'projects')
  const [project] = fs.readdirSync(folder)
  const owners = (await sessions()).map((s) => ({
    terminal: s.id,
    said: fs.readFileSync(path.join(folder, project, `${s.agentSession}.jsonl`), 'utf8')
  }))
  expect(owners).toHaveLength(2)
  for (const { terminal, said } of owners) expect(said).toContain(terminal)
})

for (const theme of THEMES)
  test(`the warning passes axe (${theme})`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    await expect(page.locator('.session-warning:visible')).toHaveCount(2)
    const result = await new AxeBuilder({ page })
      .setLegacyMode()
      .include('.session-warning')
      .include('.session-warning-mark')
      .analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
    await shot(`warning-files-${theme}`)
  })

test('it leads to the other session by keyboard and is put away for both', async () => {
  const { page } = launched
  const [first, second] = ids
  await sameFiles(first).getByRole('button', { name: 'Show the other session' }).press('Enter')
  await expect(pane(second).locator('textarea').first()).toBeFocused()
  await sameFiles(second).getByRole('button', { name: 'Got it' }).press('Enter')
  await expect(page.locator('.session-warning')).toHaveCount(0)
  await expect(page.locator('.session-warning-mark')).toHaveCount(0)
  await type(first, 'end')
  await type(second, 'end')
})

test('a failing command is told away from the session, and only that agent is stopped', async () => {
  test.setTimeout(60_000)
  const { page } = launched
  const [first, second] = ids
  await expect.poll(() => status(first), { timeout: 30_000 }).not.toBe('working')
  await goTo(page, 'home')
  await page.addStyleTag({ content: '.toasts.toasts { display: flex !important; }' })
  await type(second, 'edit src/other.ts')
  await type(first, 'fail npm test -- board')
  const message = page
    .getByRole('alertdialog')
    .filter({ hasText: 'First: The agent keeps repeating a command that fails' })
  await expect(message).toBeVisible({ timeout: 30_000 })
  await message.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(failing(first)).toContainText('npm test -- board')
  await expect(failing(first)).toContainText('3×')
  await shot('warning-command')
  await failing(first).getByRole('button', { name: 'Stop the agent' }).click()
  await expect.poll(() => status(first), { timeout: 30_000 }).not.toBe('working')
  await expect(failing(first)).toHaveCount(0)
  expect(await status(second)).toBe('working')
  expect((await sessions()).map((s) => s.id).toSorted()).toEqual([...ids].toSorted())
})

const question = () => launched.page.getByRole('dialog', { name: 'Stop every agent?' })
const askToStopAll = async (): Promise<void> => {
  const { page } = launched
  await page.locator('.statusbar .work-day-button').click()
  await page
    .getByRole('dialog', { name: "Agents' work today" })
    .getByRole('button', { name: 'Stop every agent' })
    .click()
  await expect(question().getByRole('listitem')).toHaveCount(2)
}

for (const theme of THEMES)
  test(`the question before every agent is stopped passes axe (${theme})`, async () => {
    const { page } = launched
    const [first, second] = ids
    if ((await status(first)) !== 'working') await type(first, 'edit src/one.ts')
    await expect
      .poll(() => Promise.all([status(first), status(second)]), { timeout: 30_000 })
      .toEqual(['working', 'working'])
    await setTheme(page, theme)
    await askToStopAll()
    await expect(question().getByRole('listitem')).toContainText(['First', 'Second'])
    const result = await new AxeBuilder({ page }).setLegacyMode().include('[role="dialog"]').analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
    await shot(`stop-every-agent-${theme}`)
    await page.keyboard.press('Escape')
    await expect(question()).toHaveCount(0)
    expect(await status(first)).toBe('working')
  })

test('every agent is stopped after one question and the sessions stay', async () => {
  test.setTimeout(60_000)
  const { page } = launched
  await askToStopAll()
  await question().getByRole('button', { name: 'Stop all' }).press('Enter')
  await expect
    .poll(async () => (await sessions()).filter((s) => s.status === 'working').length, { timeout: 30_000 })
    .toBe(0)
  expect((await sessions()).map((s) => s.id).toSorted()).toEqual([...ids].toSorted())
  await page.keyboard.press('ControlOrMeta+k')
  await page.locator('.palette input').fill('Stop every agent')
  await page.keyboard.press('Enter')
  const nothing = page.getByRole('dialog', { name: 'No agent is working now' })
  await nothing.getByRole('button', { name: 'Close' }).last().click()
  await expect(nothing).toHaveCount(0)
})
