/*
 * Tests the chat service of the main process: the events of a call reach the renderer, and a call that was stopped or
 * replaced by a newer message for the same chat says nothing more, so the error and the end its killed process reports
 * cannot close the next turn. A file over the attachment limit that a message names gets its folder like an attached one.
 * A turn that ended on its own is reported once with whether it failed; a stopped or replaced one is not.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

type Run = {
  onEvent: (event: { t: string; message?: string }) => void
  signal: AbortSignal
  addDirs?: string[]
  finish: (result?: { text: string; code: number }) => void
  fail: (error: Error) => void
}
const runs: Run[] = []
const emitted: { chatId: string; event: { t: string } }[] = []

vi.mock('../src/main/bus', () => ({
  emit: (_name: string, payload: { chatId: string; event: { t: string } }) => void emitted.push(payload)
}))
vi.mock('../src/main/services/agent-tools', () => ({ rememberCommands: () => undefined }))
vi.mock('../src/main/services/attach-folder', () => ({
  namedLargeFiles: (text: string) => (text.includes('/logs/big.log') ? ['/logs/big.log'] : [])
}))
vi.mock('../src/main/services/headless', () => ({
  runHeadless: (opts: Pick<Run, 'onEvent' | 'signal' | 'addDirs'>) =>
    new Promise((resolve, reject) =>
      runs.push({
        onEvent: opts.onEvent,
        signal: opts.signal,
        addDirs: opts.addDirs,
        finish: (result = { text: 'ok', code: 0 }) => resolve(result),
        fail: reject
      })
    )
}))

const { chatSend, chatStop, onChatTurn, runningChatIds } = await import('../src/main/services/chat')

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

  it('lets the agent read the folder of a too large file the message names', async () => {
    const named = send('read /logs/big.log')
    const plain = send('hi')
    expect(runs.map((r) => r.addDirs)).toEqual([['/logs'], []])
    for (const run of runs) run.finish()
    await Promise.all([named, plain])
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

  it('reports a turn that ended, with whether it failed, and names the chats that run', async () => {
    const turns: Array<[string, boolean]> = []
    const off = onChatTurn((id, failed) => turns.push([id, failed]))
    const end = async (settle: (run: Run) => void): Promise<void> => {
      const turn = send('go')
      expect(runningChatIds()).toEqual(['c'])
      settle(runs[runs.length - 1])
      await turn
      expect(runningChatIds()).toEqual([])
    }
    await end((run) => run.finish())
    await end((run) => run.finish({ text: 'partly done', code: 1 }))
    await end((run) => run.finish({ text: ' ', code: 1 }))
    await end((run) => run.fail(new Error('no such folder')))
    expect(turns).toEqual([
      ['c', false],
      ['c', false],
      ['c', true],
      ['c', true]
    ])
    const stopped = send('stop me')
    chatStop('c')
    runs[runs.length - 1].finish()
    await stopped
    expect(turns).toHaveLength(4)
    off()
  })
})
