/*
 * Tests the chat service of the main process: the events of a call reach the renderer, and a call that was stopped or
 * replaced by a newer message for the same chat says nothing more, so the error and the end its killed process reports
 * cannot close the next turn.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

type Run = { onEvent: (event: { t: string; message?: string }) => void; signal: AbortSignal; finish: () => void }
const runs: Run[] = []
const emitted: { chatId: string; event: { t: string } }[] = []

vi.mock('../src/main/bus', () => ({
  emit: (_name: string, payload: { chatId: string; event: { t: string } }) => void emitted.push(payload)
}))
vi.mock('../src/main/services/agent-tools', () => ({ rememberCommands: () => undefined }))
vi.mock('../src/main/services/headless', () => ({
  runHeadless: (opts: { onEvent: Run['onEvent']; signal: AbortSignal }) =>
    new Promise<void>((resolve) => runs.push({ onEvent: opts.onEvent, signal: opts.signal, finish: resolve }))
}))

const { chatSend, chatStop } = await import('../src/main/services/chat')

const send = (text: string) =>
  chatSend({ chatId: 'c', agent: 'claude', cwd: '/x', text, allowEdits: false }) as Promise<void>

beforeEach(() => {
  runs.length = 0
  emitted.length = 0
})

describe('chat service', () => {
  it('passes the events of a running call on', async () => {
    const done = send('hi')
    runs[0].onEvent({ t: 'text' })
    runs[0].onEvent({ t: 'done' })
    runs[0].finish()
    await done
    expect(emitted.map((e) => e.event.t)).toEqual(['text', 'done'])
  })

  it('drops the late error and end of a stopped call', async () => {
    const first = send('one')
    chatStop('c')
    expect(runs[0].signal.aborted).toBe(true)
    const second = send('two')
    runs[0].onEvent({ t: 'error', message: 'killed' })
    runs[0].onEvent({ t: 'done' })
    runs[0].finish()
    await first
    expect(emitted).toEqual([])
    runs[1].onEvent({ t: 'done' })
    runs[1].finish()
    await second
    expect(emitted.map((e) => e.event.t)).toEqual(['done'])
  })

  it('drops the events of a call replaced by a newer message', async () => {
    const first = send('one')
    const second = send('two')
    expect(runs[0].signal.aborted).toBe(true)
    runs[0].onEvent({ t: 'done' })
    runs[0].finish()
    runs[1].finish()
    await Promise.all([first, second])
    expect(emitted).toEqual([])
  })
})
