/*
 * End-to-end check, on every system, of a chat with Cursor in the agent panel of the built app. The agent is a script that
 * writes down its arguments and answers as JSON, so no account is needed. On Windows it is laid out as the Cursor CLI: a
 * cursor-agent.cmd that would go through PowerShell, beside a `versions` folder with a node.exe and an index.js. A prompt
 * with several lines and with characters that cmd.exe reads as commands arrives whole, one message makes one chat, and a
 * second chat comes only from the menu of a message. A message also opens a settled chat again, and the long path of a tool
 * does not make the chat scroll sideways.
 * Run: npm run build, then npm run test:e2e -- cursor-chat
 */

import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp } from './helpers'

const AGENT = (calls: string) => `
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === '-p') {
  fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + '\\n')
  const readToolCall = { args: { path: 'C:/work/' + 'folder/'.repeat(40) } }
  console.log(JSON.stringify({ type: 'tool_call', subtype: 'started', tool_call: { readToolCall } }))
  setTimeout(() => {
    console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'It works.' }] } }))
    console.log(JSON.stringify({ type: 'result', session_id: 'talk-1' }))
  }, 300)
} else console.log('2026.11.30')
`

const PROMPT = 'First line & echo one\nsecond "line" %PATH% | more'

function installCursor(dir: string, calls: string): void {
  if (process.platform !== 'win32') {
    fs.writeFileSync(path.join(dir, 'index.js'), AGENT(calls))
    const script = `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/index.js" "$@"\n`
    fs.writeFileSync(path.join(dir, 'cursor-agent'), script, { mode: 0o755 })
    return
  }
  const release = path.join(dir, 'versions', '2026.11.30-abc')
  fs.mkdirSync(release, { recursive: true })
  fs.copyFileSync(process.execPath, path.join(release, 'node.exe'))
  fs.writeFileSync(path.join(release, 'index.js'), AGENT(calls))
  fs.writeFileSync(
    path.join(dir, 'cursor-agent.cmd'),
    '@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0cursor-agent.ps1" %*\r\n'
  )
}

test('a message with several lines reaches Cursor and makes no second chat', async () => {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-cursor-')))
  const log = path.join(temp, 'calls')
  const calls = (): string[][] =>
    fs.existsSync(log)
      ? fs
          .readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as string[])
      : []
  const bin = path.join(temp, 'bin')
  const folder = path.join(temp, 'demo')
  fs.mkdirSync(bin)
  fs.mkdirSync(folder)
  installCursor(bin, log)
  fs.writeFileSync(path.join(temp, 'no-shell'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const project = {
    id: 'p1',
    name: 'demo',
    path: folder,
    color: '#2563eb',
    addedAt: '2026-12-01T10:00:00Z',
    config: {}
  }
  const chat = {
    id: 'chat-cursor',
    agent: 'cursor',
    cwd: folder,
    projectId: 'p1',
    title: 'Cursor',
    allowEdits: true,
    busy: false,
    messages: [],
    dock: true
  }
  const { page, close } = await launchApp(
    (dir) => {
      fs.writeFileSync(path.join(dir, 'projects.json'), JSON.stringify([project]))
      fs.writeFileSync(path.join(dir, 'chats.json'), JSON.stringify([chat]))
      fs.writeFileSync(path.join(dir, 'session-park.json'), JSON.stringify({ 'chat-cursor': { settledAt: 1 } }))
    },
    {
      PATH: [bin, process.env.PATH ?? ''].join(path.delimiter),
      ...(process.platform === 'win32' ? {} : { SHELL: path.join(temp, 'no-shell'), HOME: temp })
    }
  )
  const dock = page.locator('.dock')
  const composer = dock.locator('.composer-box > textarea')
  const user = dock.locator('.bubble.user')
  try {
    if (!(await dock.isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
    await composer.waitFor({ state: 'visible' })
    const settled = () =>
      page.evaluate(async () => {
        const bridge = (window as unknown as { skribly: { invoke: (m: string) => Promise<object> } }).skribly
        return Object.keys(await bridge.invoke('sessionParks'))
      })
    expect(await settled()).toEqual(['chat-cursor'])
    await composer.fill(PROMPT)
    await composer.press('Enter')
    await expect(dock.locator('.bubble.agent').last()).toContainText('It works.')
    expect(await settled()).toEqual([])
    const wider = await dock.locator('.chat').evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(wider).toBe(0)
    const [args] = calls()
    expect(args[1].split(/\r?\n/)).toEqual(PROMPT.split('\n'))
    expect(args).toContain('--trust')
    await expect(dock.locator('.chat')).toHaveAttribute('data-chat', 'chat-cursor')

    await expect(composer).toBeFocused()
    await expect(page.getByRole('listbox', { name: 'Prompt suggestions' })).toHaveCount(0)
    await expect(user.getByRole('button')).toHaveCount(1)
    await user.getByRole('button', { name: 'More message actions' }).click()
    await page.getByRole('button', { name: 'Open a copy of this chat' }).click()
    await expect(dock.locator('.chat')).not.toHaveAttribute('data-chat', 'chat-cursor')
    await expect(user).toHaveCount(1)
    expect(calls()).toHaveLength(1)
  } finally {
    await close()
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
  }
})
