/*
 * The chat store of the renderer against a stubbed bridge: only the composer's own send takes the answer chosen with
 * Reply, a shell command of the chat never reaches the agent as history, and the rows of a shell command and of a model
 * change keep their marks through a save and a restart, as a sent message keeps the paths of its files.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chat, chatStatus, isUnseen, useChats as Store, waitingChats } from '../src/renderer/src/store/chats'

const sent: { method: string; args: unknown[] }[] = []
let useChats: typeof Store
let statusOf: typeof chatStatus
let waits: typeof isUnseen
let waiting: typeof waitingChats
let saved: (chats: Chat[]) => Chat[]

const chat = (patch: Partial<Chat> = {}): Chat =>
  ({ id: 'c', agent: 'claude', cwd: '/work', title: 'Chat', messages: [], busy: false, ...patch }) as Chat

const promptOf = (): string => JSON.stringify(sent.filter((s) => s.method === 'chatSend').map((s) => s.args))
const messagesOf = () => useChats.getState().chats[0].messages

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  sent.length = 0
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('window', {
    skribly: {
      platform: 'darwin',
      on: () => () => undefined,
      invoke: async (method: string, ...args: unknown[]) => {
        sent.push({ method, args })
        if (method === 'chatShell') return { output: 'secret listing', exitCode: 3, timedOut: false }
        return undefined
      }
    }
  })
  const store = await import('../src/renderer/src/store/chats')
  useChats = store.useChats
  statusOf = store.chatStatus
  waits = store.isUnseen
  waiting = store.waitingChats
  saved = (chats) => store.restoreChats(JSON.parse(JSON.stringify(store.chatsToSave(chats))))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the answer chosen with Reply', () => {
  it('stays for the composer when another part of the app sends a message', async () => {
    useChats.setState({ chats: [chat()], replies: { c: 'the chosen answer' } })
    await useChats.getState().send('c', 'automatic')
    expect(promptOf()).toContain('automatic')
    expect(promptOf()).not.toContain('the chosen answer')
    expect(useChats.getState().replies.c).toBe('the chosen answer')
  })

  it('goes with the message of the composer and is then used up', async () => {
    useChats.setState({ chats: [chat()], replies: { c: 'the chosen answer' } })
    await useChats.getState().send('c', 'mine', [], { reply: true })
    expect(promptOf()).toContain('the chosen answer')
    expect(useChats.getState().replies.c).toBeUndefined()
  })
})

describe('a shell command of a chat', () => {
  it('shows its rows and keeps them out of the history an agent gets', async () => {
    useChats.setState({ chats: [chat({ rewound: true, messages: [{ role: 'user', text: 'an earlier question' }] })] })
    await useChats.getState().runShell('c', 'ls secrets')
    expect(messagesOf().slice(1)).toEqual([
      { role: 'user', text: '!ls secrets', shell: true },
      { role: 'tool', text: expect.stringContaining('secret listing'), shell: true }
    ])
    await useChats.getState().send('c', 'go on')
    expect(promptOf()).toContain('an earlier question')
    expect(promptOf()).not.toContain('secret')
  })

  it('stays marked after a restart, as does a model change', () => {
    const messages = [
      { role: 'user', text: '!ls', shell: true },
      { role: 'tool', text: 'Model: a → b', change: true }
    ] as Chat['messages']
    expect(saved([chat({ messages })])[0].messages).toEqual(messages)
  })
})

describe('the files of a sent message', () => {
  it('stay with the message through a save and a restart, beside the lines that name them', async () => {
    useChats.setState({ chats: [chat()] })
    await useChats.getState().send('c', 'look', ['/x/a.txt'])
    const [first] = messagesOf()
    expect(first).toEqual({ role: 'user', text: 'look\n\n📎 a.txt', files: ['/x/a.txt'] })
    expect(saved(useChats.getState().chats)[0].messages[0]).toEqual(first)
  })

  it('are left out when a saved list is not a list of paths', () => {
    const odd = chat({ messages: [{ role: 'user', text: 'x', files: 'a' as unknown as string[] }] })
    expect(saved([odd])[0].messages).toEqual([{ role: 'user', text: 'x' }])
  })
})

describe('the state of a chat', () => {
  it('is done while an ended answer is unseen, and an archived chat does not wait', () => {
    expect(statusOf(chat({ busy: true, unseen: true }))).toBe('working')
    expect(statusOf(chat({ unseen: true }))).toBe('done')
    expect(statusOf(chat())).toBe('idle')
    expect(waits(chat({ unseen: true }))).toBe(true)
    expect(waits(chat({ unseen: true, archived: { at: 1 } as Chat['archived'] }))).toBe(false)
  })

  it('says that the turn failed, and a snoozed or settled chat does not wait', () => {
    expect(statusOf(chat({ unseen: true, failed: true }))).toBe('failed')
    expect(statusOf(chat({ failed: true }))).toBe('idle')
    const list = ['a', 'b', 'c'].map((id) => chat({ id, unseen: true }))
    expect(waiting(list, { a: { snoozeUntil: 50 }, b: { settledAt: 1 } }, 10).map((c) => c.id)).toEqual(['c'])
    expect(waiting(list, { a: { snoozeUntil: 50 }, b: { settledAt: 1 } }, 60).map((c) => c.id)).toEqual(['a', 'c'])
  })
})
