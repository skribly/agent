/*
 * Tests the export of a chat to Markdown: only the messages of the person and the answers go into the file, keys are
 * masked with the app's own function in the text, the title and the suggested file name, an answer cut off inside a
 * code block does not swallow the rest, and nothing is written when the save dialog is cancelled or there is nothing to
 * export.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chatFileName, chatMarkdown, hasConversation, parseChatExport } from '../src/shared/chat-export'

const dialogs = vi.hoisted(() => ({
  target: undefined as string | undefined,
  options: [] as { defaultPath: string }[]
}))
vi.mock('electron', async () => {
  const stub = await import('./helpers/electron')
  const dialog = {
    ...stub.dialog,
    showSaveDialog: async (...args: unknown[]) => {
      dialogs.options.push(args.at(-1) as { defaultPath: string })
      return { canceled: !dialogs.target, filePath: dialogs.target }
    }
  }
  return { ...stub, default: { ...stub, dialog }, dialog }
})

const LABELS = {
  user: 'You',
  agent: 'Agent',
  project: 'Project',
  exported: 'Exported',
  files: 'Files',
  fresh: 'New context'
}
const githubKey = ['ghp', 'a1B2'.repeat(9)].join('_')
const googleKey = `AIza${'Zx9_'.repeat(9).slice(0, 35)}`

const chat = {
  title: 'Fix the login',
  agent: 'Claude Code',
  project: 'shop',
  messages: [
    { role: 'user', text: 'Why does login fail?\n\n📎 login.ts', files: ['/work/shop/login.ts'] },
    { role: 'tool', text: 'Read login.ts' },
    { role: 'agent', text: 'The token is stale.\n\n```ts\nrefresh()' },
    { role: 'tool', text: 'ls\nsecret-output', shell: true },
    { role: 'error', text: 'Agent stopped' },
    { role: 'tool', text: 'Fresh', fresh: true },
    { role: 'user', text: 'Thanks' },
    { role: 'agent', text: '  ' }
  ]
}

const answer = (text: string): string =>
  chatMarkdown({ title: 't', agent: 'a', messages: [{ role: 'agent', text }] }, LABELS, 'd')

describe('the Markdown of a chat', () => {
  it('holds the conversation and leaves out tool steps, shell output and errors', () => {
    expect(chatMarkdown(chat, LABELS, '2026-12-31')).toBe(
      [
        '# Fix the login',
        '',
        '- Project: shop',
        '- Agent: Claude Code',
        '- Exported: 2026-12-31',
        '',
        '## You',
        '',
        'Why does login fail?',
        '',
        'Files: `login.ts`',
        '',
        '## Agent',
        '',
        'The token is stale.',
        '',
        '```ts',
        'refresh()',
        '```',
        '',
        '---',
        '',
        '*New context*',
        '',
        '## You',
        '',
        'Thanks',
        ''
      ].join('\n')
    )
  })

  it('masks keys in the messages, the title and the suggested file name', () => {
    const leaky = {
      title: `Rotate ${githubKey}`,
      agent: 'Codex',
      messages: [{ role: 'agent', text: `Use ${googleKey} and DB_PASSWORD=correct-horse-battery-9` }]
    }
    const text = chatMarkdown(leaky, LABELS, '2026-12-31') + chatFileName(leaky.title)
    for (const key of [githubKey, googleKey, 'correct-horse-battery-9']) expect(text).not.toContain(key)
    expect(text).toContain('••••')
  })

  it('closes a code block only when it was left open', () => {
    expect(answer('```\na\n```').match(/```/g)).toHaveLength(2)
    expect(answer('~~~~\n```\na')).toContain('```\na\n~~~~\n')
  })

  it('suggests a safe file name', () => {
    expect(chatFileName('../a/b: c?')).toBe('b- c.md')
    expect(chatFileName('  ')).toBe('chat.md')
  })
})

describe('what can be exported', () => {
  it('needs a message with text', () => {
    expect(hasConversation(chat.messages)).toBe(true)
    expect(
      hasConversation([
        { role: 'tool', text: 'x' },
        { role: 'agent', text: ' ' }
      ])
    ).toBe(false)
  })

  it('refuses data that is not a chat', () => {
    expect(parseChatExport({ title: 't', agent: 'a', messages: [{ role: 'user', text: 4 }] })).toBeUndefined()
    expect(parseChatExport({ title: 't', agent: 'a' })).toBeUndefined()
    expect(parseChatExport(null)).toBeUndefined()
    expect(parseChatExport({ ...chat, extra: 1 })).toEqual(chat)
  })
})

describe('saving the file', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-chat-export-'))
    vi.stubEnv('SKRIBLY_DATA_DIR', dir)
    dialogs.options.length = 0
    dialogs.target = undefined
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('writes the chosen file with keys masked', async () => {
    const { exportChat } = await import('../src/main/services/chat-export')
    dialogs.target = path.join(dir, 'talk.md')
    const messages = [{ role: 'user', text: `My key is ${githubKey}` }]
    expect(await exportChat({ title: 'Talk', agent: 'Codex', messages })).toBe(dialogs.target)
    const saved = fs.readFileSync(dialogs.target, 'utf8')
    expect(saved).toContain('My key is ghp_')
    expect(saved).not.toContain(githubKey)
    expect(dialogs.options[0].defaultPath).toBe('Talk.md')
  })

  it('writes nothing when the dialog is cancelled or the chat is empty', async () => {
    const { exportChat } = await import('../src/main/services/chat-export')
    const before = fs.readdirSync(dir)
    expect(await exportChat({ title: 'Talk', agent: 'Codex', messages: [{ role: 'user', text: 'Hi' }] })).toBeNull()
    expect(fs.readdirSync(dir)).toEqual(before)
    await expect(exportChat({ title: 'Talk', agent: 'Codex', messages: [] })).rejects.toThrow(
      'W tej rozmowie nie ma jeszcze nic do zapisania.'
    )
    expect(dialogs.options).toHaveLength(1)
  })
})
