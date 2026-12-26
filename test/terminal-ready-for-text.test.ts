/*
 * Tests on real panes that a text typed by the app itself waits for the agent's own prompt: a pane whose agent runs and
 * is at rest takes it, a pane whose agent ended and left the shell in front does not, although it is still an agent's
 * pane, and neither does a plain shell or a pane that is gone. What goes to the pane tells whether a prompt was left unsent. The agents are stand-ins on a PATH of the test, started
 * by a bash without profiles, so no real agent runs. Windows and tmux do not tell which program is in front, so the test
 * is for macOS and Linux.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const {
  createTerminal,
  getTerminal,
  killTerminal,
  readyForText,
  sendText,
  setPaneMessages,
  terminalEvents,
  typedInput,
  writeTerminal
} = await import('../src/main/services/pty')

const saved = { PATH: process.env.PATH, SHELL: process.env.SHELL }
const panes: string[] = []
let dir: string

const script = (name: string, body: string): string => {
  const file = path.join(dir, name)
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  return file
}

const restedStatus = async (id: string, until = Date.now() + 15_000): Promise<string | undefined> => {
  const status = getTerminal(id)?.status
  if (status === 'idle' || status === 'done' || Date.now() > until) return status
  await new Promise((r) => setTimeout(r, 100))
  return restedStatus(id, until)
}

const open = async (kind: 'claude' | 'codex' | 'shell'): Promise<string> => {
  const { id } = await createTerminal({ kind, cwd: dir })
  panes.push(id)
  await new Promise((r) => setTimeout(r, 4500))
  expect(await restedStatus(id)).toMatch(/idle|done/u)
  return id
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-ready-'))
  fs.symlinkSync('/bin/cat', path.join(dir, 'claude'))
  script('codex', 'exit 0')
  process.env.SHELL = script('sh-test', 'exec /bin/bash --norc --noprofile')
  process.env.PATH = `${dir}:/usr/bin:/bin`
})

afterAll(() => {
  for (const id of panes) killTerminal(id)
  Object.assign(process.env, saved)
  fs.rmSync(dir, { recursive: true, force: true })
})

describe.skipIf(process.platform === 'win32')('readyForText', () => {
  it('takes a text only at the prompt of a running agent', { timeout: 60_000 }, async () => {
    const [running, ended, shell] = await Promise.all([open('claude'), open('codex'), open('shell')])
    expect(getTerminal(ended)?.agent).toBe('codex')
    expect([running, ended, shell, 'gone'].map((id) => readyForText(id))).toEqual([true, false, false, false])
  })

  it('knows whether something typed in the pane was not sent', async () => {
    const [id] = panes
    expect(typedInput(id).pending).toBe(false)
    writeTerminal(id, 'half a prompt')
    expect(typedInput(id)).toMatchObject({ pending: true })
    expect(typedInput(id).at).toBeGreaterThan(0)
    writeTerminal(id, '\r')
    expect(typedInput(id).pending).toBe(false)
    sendText(id, 'a line of the app')
    expect(typedInput(id).pending).toBe(true)
    await new Promise((r) => setTimeout(r, 150))
    expect(typedInput(id).pending).toBe(false)
    expect(typedInput('gone').pending).toBe(true)
  })

  it('publishes the messages of a pane and takes them away', async () => {
    const [id] = panes
    const seen: Array<number | undefined> = []
    const listen = (info: { messages?: unknown[] }) => seen.push(info.messages?.length)
    terminalEvents.on('status', listen)
    setPaneMessages(id, [])
    setPaneMessages(id, [{ id: 'a', author: null, text: 'x', at: '', state: 'waiting' }])
    setPaneMessages(id, [])
    terminalEvents.off('status', listen)
    expect(seen).toEqual([1, undefined])
  })
})
