/*
 * A shell command of the chat in a real bash (macOS and Linux only): the output holds no echo of the command, every
 * line of a command of several lines answers, a comment at its end does not keep the shell open, and the exit code is
 * the command's own.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ home: '' }))
vi.mock('electron', async () => {
  const stub = await import('./helpers/electron')
  return { ...stub, app: { ...stub.app, getPath: () => state.home } }
})

const canRun = process.platform !== 'win32' && fs.existsSync('/bin/bash')

describe.skipIf(!canRun)('a shell command of a chat in a real shell', () => {
  beforeAll(() => {
    state.home = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-shell-'))
    fs.writeFileSync(path.join(state.home, '.bash_profile'), 'echo Welcome\n')
    vi.stubEnv('SHELL', '/bin/bash')
    vi.stubEnv('HOME', state.home)
  })
  afterAll(() => {
    vi.unstubAllEnvs()
    fs.rmSync(state.home, { recursive: true, force: true })
  })

  it.each([
    ['echo one\necho two', 'one\ntwo', 0],
    ['echo hi # a note', 'hi', 0],
    [`echo ${'x'.repeat(200)}`, 'x'.repeat(200), 0],
    ['printf "a\\nb"; (exit 7)', 'a\nb', 7]
  ])('runs %j', async (command, output, exitCode) => {
    const { runChatShell } = await import('../src/main/services/chat-shell')
    expect(await runChatShell('c', state.home, command, undefined, 8000)).toEqual({ output, exitCode })
  })
})
