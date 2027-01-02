/*
 * Tests of the sign-in of the agents: every agent with a sign-in is a built-in one, a status command or a file tells
 * whether the person is signed in, an agent that cannot be asked counts as not signed in, an older
 * Antigravity CLI keeps its own screen, and the install command of
 * Windows differs from the one of macOS and Linux where the maker has two.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as EnvModule from '../src/main/env'

const h = vi.hoisted(() => ({ result: { code: 0, stdout: '', stderr: '' } }))

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/env', async (original) => ({
  ...(await original<typeof EnvModule>()),
  which: (command: string) => `/bin/${command}`,
  run: async () => h.result
}))

const { AGENT_LOGIN, olderLogin, signedIn } = await import('../src/main/services/agent-login')
const { AGENTS, installCommandOf } = await import('../src/main/services/agents')

const answer = (code: number, stdout = '') => {
  h.result = { code, stdout, stderr: '' }
}

describe('signedIn', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('asks Claude Code, Codex and Antigravity by the exit code', async () => {
    answer(0)
    expect(await signedIn('claude')).toBe(true)
    expect(await signedIn('codex')).toBe(true)
    expect(await signedIn('antigravity')).toBe(true)
    answer(1)
    expect(await signedIn('claude')).toBe(false)
    expect(await signedIn('antigravity')).toBe(false)
  })

  it('reads the answer of Cursor, which ends with 0 either way', async () => {
    answer(0, 'Logged in as anna@example.com')
    expect(await signedIn('cursor')).toBe(true)
    answer(0, 'Not logged in')
    expect(await signedIn('cursor')).toBe(false)
  })

  it('looks for the file that the sign-in of Grok Build leaves', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'grok-home-'))
    vi.stubEnv('GROK_HOME', home)
    expect(await signedIn('grok')).toBe(false)
    fs.writeFileSync(path.join(home, 'auth.json'), '')
    expect(await signedIn('grok')).toBe(true)
    fs.rmSync(home, { recursive: true })
  })

  it('opens the sign-in when it cannot be known', async () => {
    expect(await signedIn('opencode')).toBe(false)
  })
})

describe('olderLogin', () => {
  it('gives the screen of Antigravity CLI from before its sign-in command', async () => {
    answer(0, '1.5.27')
    expect(await olderLogin('antigravity')).toBe('agy')
    answer(0, 'agy 1.5.28')
    expect(await olderLogin('antigravity')).toBeUndefined()
    answer(1)
    expect(await olderLogin('antigravity')).toBeUndefined()
    answer(0, '0.1.0')
    expect(await olderLogin('claude')).toBeUndefined()
  })
})

describe('commands of the agents', () => {
  it('starts each sign-in with the command of its agent', () => {
    const logins = AGENTS.flatMap((agent) => {
      const command = AGENT_LOGIN[agent.id]?.command
      return command ? [[agent.command, command.split(' ')[0]]] : []
    })
    expect(logins).toHaveLength(Object.keys(AGENT_LOGIN).length)
    for (const [command, started] of logins) expect(started).toBe(command)
  })

  it('uses the Windows installer on Windows', () => {
    for (const id of ['cursor', 'grok', 'antigravity']) {
      const agent = AGENTS.find((a) => a.id === id)
      if (!agent) throw new Error(id)
      expect(installCommandOf(agent, 'win32')).toMatch(/^irm .+ \| iex$/)
      expect(installCommandOf(agent, 'darwin')).toMatch(/^curl .+ \| bash$/)
    }
  })
})
