/*
 * Tests of chat secrets: keys found by shape or in an assignment, the reference left in the text, names that cannot
 * replace a real variable, the note for the agent, the store that keeps only names in the open, and a chat call that
 * gets the values in its environment and never repeats them. Token-shaped values are built when the test runs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { freeName, hideSecrets, secretName, swapReference, takeKeys, withSecretNote } from '../src/shared/chat-secrets'
import type { parseLine } from '../src/main/services/headless'
import { findKeys, maskKey } from '../src/shared/secret-text'

const files = new Map<string, unknown>()
const secrets = new Map<string, string>()
const emitted: unknown[] = []
type RunOptions = {
  env?: Record<string, string>
  hide: (text: string) => string
  onEvent: (event: unknown) => void
}
const runs: RunOptions[] = []
vi.mock('../src/main/store', () => ({
  readJson: (name: string, fallback: unknown) => files.get(name) ?? fallback,
  writeJson: (name: string, value: unknown) => files.set(name, value),
  getSecret: async (key: string) => secrets.get(key),
  setSecret: async (key: string, value?: string) => void (value ? secrets.set(key, value) : secrets.delete(key))
}))
vi.mock('../src/main/bus', () => ({ emit: (_: string, payload: unknown) => emitted.push(payload) }))
vi.mock('../src/main/services/agent-tools', () => ({ rememberCommands: () => undefined }))
vi.mock('../src/main/services/agents', () => ({ agentPath: () => '', agentSpec: () => ({}) }))
vi.mock('../src/main/services/headless', async (actual) => ({
  runHeadless: async (opts: RunOptions) => {
    runs.push(opts)
    const real = await actual<{ parseLine: typeof parseLine }>()
    const value = opts.env?.VAULT_GITHUB ?? 'nothing'
    const content = [
      { type: 'text', text: `the key is ${value}` },
      { type: 'tool_use', name: 'Bash', input: { command: `${'x'.repeat(150)} ${value}` } },
      { type: 'tool_use', id: 't1', name: 'Task', input: { prompt: `${'y'.repeat(110)} ${value}` } },
      { type: 'tool_use', name: 'TodoWrite', input: { todos: [{ content: `rotate ${value}` }] } }
    ]
    const lines = [
      { type: 'assistant', message: { content } },
      { type: 'error', message: `${'z'.repeat(390)} ${value}` }
    ]
    for (const line of lines) real.parseLine(JSON.stringify(line), opts.hide).forEach(opts.onEvent)
    if (opts.env) throw new Error(`cannot start with ${value}`)
  }
}))
const { chatSecretEnv, chatSecretRemove, chatSecrets, chatSecretSave } =
  await import('../src/main/services/chat-secrets')
const { chatSend } = await import('../src/main/services/chat')

const github = 'ghp_' + 'a1B2'.repeat(9)
const claude = ['sk', 'ant', 'q7'.repeat(20)].join('-')

describe('finding keys', () => {
  it('finds the shapes of services and assigned values, not examples or references', () => {
    const text = `use ${github} and ${claude}; DATADOG_API_KEY="${'0f'.repeat(16)}"`
    expect(findKeys(text).map((h) => h.label)).toEqual(['GITHUB', 'ANTHROPIC', 'DATADOG_API_KEY'])
    expect(findKeys('API_KEY=$SOME_OTHER_VARIABLE_NAME API_KEY=your_key_goes_here_please')).toEqual([])
    expect(findKeys('the key of the map is a long sentence')).toEqual([])
    expect(maskKey(github)).toBe('ghp_••••B2')
  })

  it('leaves a reference in the text, one per value', () => {
    const found = takeKeys(`A ${github} B ${github} C ${claude}`, ['VAULT_GITHUB'])
    expect(found.text).toBe('A $VAULT_GITHUB_2 B $VAULT_GITHUB_2 C $VAULT_ANTHROPIC')
    expect(found.secrets).toEqual([
      { name: 'VAULT_GITHUB_2', value: github },
      { name: 'VAULT_ANTHROPIC', value: claude }
    ])
    expect(takeKeys('nothing here', [])).toEqual({ text: 'nothing here', secrets: [] })
  })
})

describe('names and references', () => {
  it('gives every name the prefix and cleans it', () => {
    expect(secretName('path')).toBe('VAULT_PATH')
    expect(secretName(' vault_my key! ')).toBe('VAULT_MY_KEY')
    expect(secretName('??')).toBe('')
    expect(freeName('', ['VAULT_VALUE'])).toBe('VAULT_VALUE_2')
  })

  it('swaps only the whole reference', () => {
    expect(swapReference('$VAULT_A $VAULT_A_2', 'VAULT_A', '$&')).toBe('$& $VAULT_A_2')
  })

  it('tells the agent about the names, but never changes a slash command', () => {
    expect(withSecretNote('Go', ['VAULT_A'])).toContain('$VAULT_A')
    expect(withSecretNote('/compact', ['VAULT_A'])).toBe('/compact')
    expect(withSecretNote('Go', [])).toBe('Go')
  })

  it('hides a repeated value', () => {
    expect(hideSecrets(`x ${github} y`, { VAULT_GITHUB: github })).toBe('x $VAULT_GITHUB y')
    expect(hideSecrets('abc', { VAULT_A: 'abc' })).toBe('abc')
    expect(hideSecrets(`x ${github}`, { VAULT_A: github.slice(0, 20), VAULT_B: github })).toBe('x $VAULT_B')
    const two = 'first line\nsecond "line"'
    expect(hideSecrets(JSON.stringify({ two }), { VAULT_A: two })).toBe('{"two":"$VAULT_A"}')
  })
})

describe('stored secrets', () => {
  beforeEach(() => {
    files.clear()
    secrets.clear()
    runs.length = 0
    emitted.length = 0
  })

  it('keeps the value apart from the list of names', async () => {
    expect(await chatSecretSave('VAULT_GITHUB', ` ${github} `)).toEqual(['VAULT_GITHUB'])
    expect(JSON.stringify([...files])).not.toContain(github)
    expect(await chatSecretEnv(['VAULT_GITHUB', 'VAULT_MISSING', 'PATH'])).toEqual({ VAULT_GITHUB: github })
    expect(await chatSecretRemove('VAULT_GITHUB')).toEqual([])
    expect(secrets.size).toBe(0)
  })

  it('refuses a name without the prefix and an empty value', async () => {
    await expect(chatSecretSave('PATH', 'x')).rejects.toThrow('Niepoprawna nazwa sekretu.')
    await expect(chatSecretSave('VAULT_A', ' ')).rejects.toThrow('Niepoprawna wartość sekretu.')
    expect(chatSecrets()).toEqual([])
  })

  it('gives the values to the call in its environment and hides them in its events', async () => {
    await chatSecretSave('VAULT_GITHUB', github)
    const base = { chatId: 'c', agent: 'claude', cwd: '/x', text: 'hi', allowEdits: false } as const
    await chatSend({ ...base, secrets: ['VAULT_GITHUB'] })
    expect(runs[0]?.env).toEqual({ VAULT_GITHUB: github })
    expect(emitted).toHaveLength(7)
    expect(JSON.stringify(emitted)).not.toContain(github.slice(0, 8))
    expect(emitted[2]).toMatchObject({ event: { id: 't1', subagent: { title: expect.stringContaining('$VAULT') } } })
    await chatSend(base)
    expect(runs[1]?.env).toBeUndefined()
  })
})
