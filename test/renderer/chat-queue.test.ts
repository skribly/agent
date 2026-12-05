/*
 * Tests the queue of the renderer chat store: a message sent while the agent answers waits instead of starting a second
 * call, goes out in order when the turn ends (also after an error), can be removed while it waits, is emptied by Stop
 * and is never saved.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const sent: { chatId: string; text: string; files?: string[] }[] = []
let listener: ((payload: { chatId: string; event: { t: string; message?: string } }) => void) | undefined

vi.mock('../../src/renderer/src/lib/api', () => ({
  api: {
    chatSend: async (opts: { chatId: string; text: string; files?: string[] }) => void sent.push(opts),
    chatStop: async () => undefined,
    gitHead: async () => undefined,
    chatSteerState: async () => ({ busy: true, injectable: false }),
    chatSteer: async () => ({ ok: false, reason: 'queued-unsupported' as const }),
    chatsSet: async () => undefined
  },
  on: (_name: string, fn: typeof listener) => {
    listener = fn
    return () => undefined
  }
}))

const { useChats, chatsToSave, restoreChats } = await import('../../src/renderer/src/store/chats')

const open = (): string =>
  useChats.getState().open({ agent: 'claude', cwd: '/x', title: 't', allowEdits: false } as never)
const chat = (id: string) => {
  const found = useChats.getState().chats.find((c) => c.id === id)
  if (!found) throw new Error(`no chat ${id}`)
  return found
}
const done = (chatId: string) => listener?.({ chatId, event: { t: 'done' } })
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  sent.length = 0
  useChats.setState({ chats: [] })
})

describe('chat queue', () => {
  it('holds a message sent during a turn and sends it when the turn ends', async () => {
    const id = open()
    await useChats.getState().send(id, 'first')
    await useChats.getState().send(id, 'second', ['/x/a.txt'])
    await useChats.getState().send(id, 'third')
    expect(sent.map((s) => s.text)).toEqual(['first'])
    expect(chat(id).queue?.map((q) => q.text)).toEqual(['second', 'third'])

    done(id)
    await settle()
    expect(sent.map((s) => s.text)).toEqual(['first', 'second'])
    expect(sent[1].files).toEqual(['/x/a.txt'])
    expect(chat(id).busy).toBe(true)
    expect(chat(id).queue?.map((q) => q.text)).toEqual(['third'])

    done(id)
    await settle()
    expect(sent.map((s) => s.text)).toEqual(['first', 'second', 'third'])
    expect(chat(id).queue).toBeUndefined()
  })

  it('goes on after an error ends the turn', async () => {
    const id = open()
    await useChats.getState().send(id, 'first')
    await useChats.getState().send(id, 'second')
    listener?.({ chatId: id, event: { t: 'error', message: 'boom' } })
    done(id)
    await settle()
    expect(sent.map((s) => s.text)).toEqual(['first', 'second'])
  })

  it('removes a waiting message and empties the queue on Stop', async () => {
    const id = open()
    await useChats.getState().send(id, 'first')
    await useChats.getState().send(id, 'second')
    await useChats.getState().send(id, 'third')
    useChats.getState().unqueue(id, 0)
    expect(chat(id).queue?.map((q) => q.text)).toEqual(['third'])
    useChats.getState().stop(id)
    expect(chat(id).queue).toBeUndefined()
    expect(chat(id).messages.some((m) => m.role === 'agent' && !m.text)).toBe(false)
    done(id)
    await settle()
    expect(sent.map((s) => s.text)).toEqual(['first'])
  })

  it('adds a hint when steer is unsupported or off', async () => {
    const id = open()
    await useChats.getState().send(id, 'first')
    await useChats.getState().send(id, 'second')
    expect(chat(id).queue?.[0]?.hint).toMatch(/nie jest dostępne/)
    useChats.getState().patch(id, { steer: false, queue: undefined })
    await useChats.getState().send(id, 'later')
    expect(chat(id).queue?.[0]?.hint).toMatch(/wyłączone/)
  })

  it('never saves or restores a queue', async () => {
    const id = open()
    await useChats.getState().send(id, 'first')
    await useChats.getState().send(id, 'second')
    const [saved] = chatsToSave(useChats.getState().chats)
    expect(saved.queue).toBeUndefined()
    const [restored] = restoreChats([{ ...chat(id), queue: [{ text: 'old', files: [] }] }])
    expect(restored.queue).toBeUndefined()
  })
})
