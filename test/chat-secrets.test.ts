/*
 * Tests of chat secrets: keys found by shape or in an assignment, the reference left in the text, names that cannot
 * replace a real variable, the note for the agent, the store that keeps only names in the open, and a chat call that
 * gets the values in its environment and never repeats them. Token-shaped values are built when the test runs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { freeName, hideSecrets, secretName, swapReference, takeKeys, withSecretNote } from '../src/shared/chat-secrets'
import { pemBlocks, pemBodies } from '../src/shared/pem-text'
import type { parseLine } from '../src/main/services/headless'
import { findKeys, keysIn, maskKey, MAX_CHECKED } from '../src/shared/secret-text'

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

const rows = Array.from({ length: 6 }, (_, i) => `${'MIIEvA1b'.repeat(8).slice(0, 63)}${i}`)
const edge = (name: string, kind = '') => ['-----', name, ` ${kind}PRIVATE `, 'KEY-----'].join('')
const pem = (kind = '') => [edge('BEGIN', kind), ...rows, edge('END', kind)].join('\n')
const account = (body: string) =>
  ['{', '  "type": "service_account",', '  "project_id": "example-demo",', `  "private_key": "${body}",`, '}'].join(
    '\n'
  )
const labels = (text: string) => findKeys(text).map((h) => h.label)

const ranges = (text: string) => pemBlocks(text).map(([from, to]) => text.slice(from, to))
const long = (part: string) => part.repeat(Math.ceil(400_000 / part.length))

describe('keys of many lines', () => {
  it('takes a private key as one secret, from BEGIN to END', () => {
    for (const kind of ['', 'RSA ', 'EC ', 'OPENSSH ', 'ENCRYPTED ']) {
      const found = takeKeys(`before\n${pem(kind)}\nafter`, [])
      expect(found.text).toBe('before\n$VAULT_PRIVATE_KEY\nafter')
      expect(found.secrets).toEqual([{ name: 'VAULT_PRIVATE_KEY', value: pem(kind) }])
    }
    expect(labels(`KEY="${pem().replaceAll('\n', String.raw`\n`)}"`)).toEqual(['PRIVATE_KEY'])
    expect(labels(`${pem()}\n${pem('RSA ')}`)).toEqual(['PRIVATE_KEY', 'PRIVATE_KEY'])
  })

  it('takes a private key that was cut at either end', () => {
    const cut = pem().split('\n').slice(0, 4)
    expect(takeKeys(`\`\`\`\n${cut.join('\n')}\n\`\`\`\n\nWhy?`, []).text).toBe('```\n$VAULT_PRIVATE_KEY\n```\n\nWhy?')
    expect(takeKeys(`${rows.join('\n')}\n${edge('END')}\nend`, []).text).toBe('$VAULT_PRIVATE_KEY\nend')
  })

  it('holds a quoted key without the quote marks', () => {
    const quote = pem()
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n')
    expect(takeKeys(quote, [])).toEqual({
      text: '> $VAULT_PRIVATE_KEY',
      secrets: [{ name: 'VAULT_PRIVATE_KEY', value: pem() }]
    })
  })

  it('takes the JSON of a service account as one secret, also when it was cut', () => {
    const json = account(pem().replaceAll('\n', String.raw`\n`))
    expect(takeKeys(`see ${json} here`, [])).toEqual({
      text: 'see $VAULT_SERVICE_ACCOUNT here',
      secrets: [{ name: 'VAULT_SERVICE_ACCOUNT', value: json }]
    })
    expect(labels(JSON.stringify({ json }))).toEqual(['SERVICE_ACCOUNT'])
    const half = json.slice(0, json.indexOf('MIIE') + 100)
    expect(takeKeys(`\`\`\`\n${half}\n\`\`\``, []).text).toBe('```\n$VAULT_SERVICE_ACCOUNT\n```')
  })

  it('leaves a mention, a public certificate and an account without its key', () => {
    expect(labels(`The file starts with ${edge('BEGIN')} and a body.`)).toEqual([])
    expect(labels(`${edge('BEGIN')}\n...\n${edge('END')}`)).toEqual([])
    expect(labels(['-----BEGIN CERTIFICATE-----', ...rows, '-----END CERTIFICATE-----'].join('\n'))).toEqual([])
    expect(labels('{"type": "service_account", "project_id": "demo"}')).toEqual([])
  })

  it('names what it found without its value', () => {
    expect(keysIn(`${pem()} ${github} ${github}`)).toEqual([
      { label: 'PRIVATE_KEY', masked: '' },
      { label: 'GITHUB', masked: 'ghp_••••B2' }
    ])
  })

  it('hides one long line of a key as well', () => {
    expect(hideSecrets(`tail: ${rows[2]}`, { VAULT_PRIVATE_KEY: pem() })).toBe('tail: $VAULT_PRIVATE_KEY')
  })

  it('hides a key that was written with escaped line breaks when it comes back decoded', () => {
    const escaped = pem().replaceAll('\n', String.raw`\n`)
    const forms = {
      VAULT_ACCOUNT: account(`${escaped}${String.raw`\n`}`),
      VAULT_LINE: escaped,
      VAULT_TWICE: escaped.replaceAll('\\', '\\\\'),
      VAULT_CUT: account(escaped).slice(0, 250)
    }
    for (const [name, value] of Object.entries(forms)) {
      const hide = (text: string) => hideSecrets(text, { [name]: value })
      expect(hide(`row ${rows[1]} end`)).toBe(`row $${name} end`)
      expect(hide(`  ${rows[0]}\r\n`)).toBe(`  $${name}\r\n`)
    }
    for (const value of [forms.VAULT_ACCOUNT, forms.VAULT_LINE, forms.VAULT_TWICE]) {
      expect(hideSecrets(`file:\n${pem()}\nend`, { VAULT_A: value })).toBe('file:\n$VAULT_A\nend')
      expect(hideSecrets(JSON.stringify({ out: pem() }), { VAULT_A: value })).toBe('{"out":"$VAULT_A"}')
    }
    expect(hideSecrets(escaped, { VAULT_A: forms.VAULT_ACCOUNT })).toBe('$VAULT_A')
  })

  it('hides the short last row of a key, but no ordinary short line of a secret', () => {
    const tail = 'Zm9vYmFyYmF6cXV4QQ=='
    const value = pem().replace(rows[5], tail)
    expect(hideSecrets(`x ${tail}`, { VAULT_A: value })).toBe('x $VAULT_A')
    expect(hideSecrets('deploy to production', { VAULT_A: 'first line of it\nproduction' })).toBe(
      'deploy to production'
    )
  })

  it('stays fast on a long hostile text, also with a letter outside Latin-1', () => {
    const begin = edge('BEGIN')
    const hostile = [' ', '"', '| `', `${begin}${' '.repeat(20_000)}`, 'eyJ-', 'eyJ--', 'KEY ', `${begin}\n`]
    hostile.push('{"type":"service_account" ', `{"type":"service_account"${'\n'.repeat(5000)}`)
    const slow: string[] = []
    for (const part of hostile)
      for (const text of [`${long(part)}x`, `ż${long(part)}x`]) {
        const started = performance.now()
        findKeys(text)
        pemBlocks(text)
        pemBodies(text)
        if (performance.now() - started > 2500) slow.push(part.slice(0, 40))
      }
    expect(slow).toEqual([])
  }, 60_000)

  it('stays fast on many markers in one row, with long rows below or above them', () => {
    const half = (part: string) => long(part).slice(0, 200_000)
    const [begins, ends] = [half(edge('BEGIN')), half(edge('END'))]
    const texts = {
      'empty rows below': `${begins}${half('\n')}`,
      'full rows below': `${begins}\n${half(`${rows[0]}\n`)}`,
      'full rows above': `${half(`${rows[0]}\n`)}${ends}`,
      'headers beside': long(`Key: ${edge('BEGIN')}\n`),
      'no body at all': long(edge('END')),
      'a body late in the row': `${edge('END')}${half('a-')}${'A'.repeat(31)}${ends}`
    }
    const slow: string[] = []
    for (const [name, text] of Object.entries(texts))
      for (const letter of ['', 'ż']) {
        const started = performance.now()
        findKeys(`${letter}${text}`)
        if (performance.now() - started > 2500) slow.push(`${letter} ${name}`)
      }
    expect(slow).toEqual([])
  }, 240_000)

  it('gives each of several markers in one row its own range', () => {
    const [begin, end] = [edge('BEGIN'), edge('END')]
    expect(ranges(`${begin} ${begin}\n${rows[0]}\n\nThe end.`)).toEqual([`${begin} `, `${begin}\n${rows[0]}`])
    expect(ranges(`x\n${rows[0]}\n${end} ${end}`)).toEqual([`${rows[0]}\n${end}`, `${rows[0]}\n${end} ${end}`])
    expect(ranges(`${begin}\n${rows[0]}\n${rows[1]} ${begin}`)).toEqual([`${begin}\n${rows[0]}`, begin])
    expect(ranges(`${begin}\n${rows[0]}\nKey: ${begin}`)).toEqual([`${begin}\n${rows[0]}\nKey: `, begin])
  })

  it('finds a web token at the start of a diff line, after a sign and after a word with a hyphen', () => {
    const token = ['eyJhbGciOiJIUzI1', 'eyJzdWIiOiIxMjM0', 'c2lnbmF0dXJl'].join('.')
    for (const before of ['', '-', '--', '+', 'Bearer ', 'token=', '"', '\n-', 'session-', 'token-', 'a.b-'])
      expect([before, takeKeys(`${before}${token}`, []).text]).toEqual([before, `${before}$VAULT_JWT`])
    expect(labels(`x_${token}`)).toEqual([])
    expect(labels(`${token} ${token}`)).toEqual(['JWT', 'JWT'])
  })

  it('checks the start of a very long text and says that the rest was not checked', () => {
    const rest = { label: 'UNCHECKED', masked: '' }
    expect(keysIn('a '.repeat(MAX_CHECKED / 2))).toEqual([])
    expect(keysIn('a '.repeat(MAX_CHECKED))).toEqual([rest])
    expect(keysIn(`${github} ${'a '.repeat(MAX_CHECKED)}`)).toEqual([{ label: 'GITHUB', masked: 'ghp_••••B2' }, rest])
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
