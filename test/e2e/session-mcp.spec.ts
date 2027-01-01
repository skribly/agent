/*
 * End-to-end check of the Skribly MCP server in every session (experimental.sessionMcp) in the built app, with a
 * stand-in for Claude Code and OpenCode (test/fixtures/session-mcp/fake-agent.mjs) that starts the server it was given
 * and lists its tools: a pane of Claude Code, a pane of OpenCode and a chat get the read-only tools, although the
 * `skribly` command is not installed, and in a folder with its own entry for the server nothing is added. The home folder
 * is a temporary one whose shell profile puts the stand-ins first in PATH, so an installed agent never starts,
 * and the `skribly` command runs without Chromium's sandbox, as Playwright runs the app itself on Linux.
 * The app starts from the repository folder, as `npm run dev` starts it, because the command looks for its script there.
 * Run: npm run build, then npm run test:e2e -- session-mcp
 */

import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eachSequential } from '../../src/main/sequential'
import { launchApp, QUIET_SETTINGS, root, type Launched } from './helpers'

interface Seen {
  name: string
  cwd: string
  tools: string[]
  said: string
}

let launched: Launched
let folder = ''
let log = ''

function standIn(name: string): void {
  const script = path.join(root, 'test', 'fixtures', 'session-mcp', 'fake-agent.mjs')
  const bin = path.join(folder, 'bin')
  if (process.platform === 'win32')
    fs.writeFileSync(path.join(bin, `${name}.cmd`), `@echo off\r\n"${process.execPath}" "${script}" ${name} %*\r\n`)
  else
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${script}" ${name} "$@"\n`, {
      mode: 0o755
    })
}

const project = (name: string): string => {
  const dir = path.join(folder, name)
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true })
  return dir
}

const seen = (cwd: string): Seen[] =>
  (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Seen)
    .filter((run) => run.cwd === cwd)

const call = (method: string, options: Record<string, unknown>): Promise<unknown> =>
  launched.page.evaluate(([name, input]) => window.skribly?.invoke(name as string, input), [method, options])

test.beforeAll(async () => {
  folder = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'skribly-session-mcp-'))
  log = path.join(folder, 'agents.log')
  fs.mkdirSync(path.join(folder, 'bin'))
  standIn('claude')
  standIn('opencode')
  for (const profile of ['.profile', '.zprofile'])
    fs.writeFileSync(path.join(folder, profile), `export PATH='${path.join(folder, 'bin')}':"$PATH"\n`)
  launched = await launchApp(
    (dir) =>
      fs.writeFileSync(
        path.join(dir, 'settings.json'),
        JSON.stringify({ language: 'en', tourDone: true, ...QUIET_SETTINGS, experimental: { sessionMcp: true } })
      ),
    {
      HOME: folder,
      USERPROFILE: folder,
      CLAUDE_CONFIG_DIR: folder,
      XDG_CONFIG_HOME: path.join(folder, '.config'),
      FAKE_AGENT_LOG: log,
      ELECTRON_DISABLE_SANDBOX: '1',
      PATH: [path.join(folder, 'bin'), process.env.PATH ?? ''].join(path.delimiter)
    },
    root
  )
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
})

const hasReadTools = (run: Seen | undefined): void => {
  expect(run?.tools, run?.said).toContain('skribly_list_panes')
  expect(run?.tools).not.toContain('skribly_start_agent')
}

test('panes and chats get the read-only tools without an installed command', async () => {
  await eachSequential(['claude', 'opencode'], async (kind) => {
    const cwd = project(`pane-${kind}`)
    const made = (await call('termCreate', { kind, cwd, cols: 100, rows: 30 })) as { id: string }
    await launched.page.waitForTimeout(12000)
    console.log('PROBE', kind, cwd, JSON.stringify(made), await call('termRead', made.id as never), fs.existsSync(log) && fs.readFileSync(log, 'utf8'))
    await expect.poll(() => seen(cwd).length, { timeout: 30_000 }).toBe(1)
    hasReadTools(seen(cwd)[0])
  })
  const cwd = project('chat')
  await call('chatSend', { chatId: 'c1', agent: 'claude', cwd, text: 'hello', allowEdits: false })
  await expect.poll(() => seen(cwd).length, { timeout: 30_000 }).toBe(1)
  hasReadTools(seen(cwd)[0])
})

test('a folder with its own entry for the server keeps it', async () => {
  const cwd = project('own')
  const entry = { command: 'skribly', args: ['mcp', '--allow-writes'] }
  fs.writeFileSync(path.join(cwd, '.mcp.json'), JSON.stringify({ mcpServers: { skribly: entry } }))
  await call('termCreate', { kind: 'claude', cwd, cols: 100, rows: 30 })
  await expect.poll(() => seen(cwd).length, { timeout: 30_000 }).toBe(1)
  expect(seen(cwd)[0].tools).toEqual([])
})
