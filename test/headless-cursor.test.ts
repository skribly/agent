/*
 * A headless run of Cursor: the folder is trusted with `--trust`, a version that does not know the flag is started again
 * without it, and an agent that writes nothing for a minute gives one notice, which an answer in time prevents. The
 * child process, agents, projects and trackers are stand-ins.
 */
import { EventEmitter } from 'node:events'
import os from 'node:os'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Agents from '../src/main/services/agents'
import type { ChatEvent } from '../src/shared/types'

type Child = EventEmitter & { stdout: PassThrough; stderr: PassThrough }
const runs = vi.hoisted(() => [] as { args: string[]; child: unknown }[])

vi.mock('node:child_process', async (load) => ({
  ...(await load<object>()),
  spawn: (_file: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      stdin: { end: () => undefined },
      kill: () => undefined
    })
    runs.push({ args, child })
    return child
  }
}))
vi.mock('../src/main/services/agents', async (load) => ({
  ...(await load<typeof Agents>()),
  agentPath: () => '/bin/cursor-agent'
}))
vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [] }))
vi.mock('../src/main/services/trackers/env', () => ({ trackerEnv: async () => ({}) }))

const { runHeadless, SILENT_HINT } = await import('../src/main/services/headless')

const ANSWER = '{"type":"assistant","message":{"content":[{"type":"text","text":"works"}]}}\n'
const child = (at: number): Child => runs[at].child as Child
const start = (events: ChatEvent[]) =>
  runHeadless({
    agent: 'cursor',
    cwd: os.tmpdir(),
    prompt: 'hi',
    allowEdits: true,
    onEvent: (event) => void events.push(event)
  })

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
afterEach(() => {
  vi.useRealTimers()
  runs.length = 0
})

describe('a headless run of Cursor', () => {
  it('trusts the folder and starts again without the flag when the version does not know it', async () => {
    const events: ChatEvent[] = []
    const result = start(events)
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0].args).toContain('--trust')
    child(0).stderr.emit('data', Buffer.from("error: unknown option '--trust'\n"))
    child(0).emit('close', 1)
    await vi.waitFor(() => expect(runs).toHaveLength(2))
    expect(runs[1].args).toEqual(runs[0].args.filter((arg) => arg !== '--trust'))
    child(1).stdout.emit('data', Buffer.from(ANSWER))
    child(1).emit('close', 0)
    expect(await result).toMatchObject({ text: 'works', code: 0 })
    expect(events.map((event) => event.t)).toEqual(['text', 'done'])
  })

  it('says after a minute of silence that the agent may wait for a sign-in', async () => {
    const events: ChatEvent[] = []
    const result = start(events)
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    vi.advanceTimersByTime(59_000)
    expect(events).toEqual([])
    vi.advanceTimersByTime(600_000)
    expect(events).toEqual([{ t: 'error', message: SILENT_HINT }])
    child(0).emit('close', 0)
    await result
  })

  it('stays quiet once the agent has written something', async () => {
    const events: ChatEvent[] = []
    const result = start(events)
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    child(0).stdout.emit('data', Buffer.from(ANSWER))
    vi.advanceTimersByTime(600_000)
    child(0).emit('close', 0)
    await result
    expect(events.map((event) => event.t)).toEqual(['text', 'done'])
  })
})
