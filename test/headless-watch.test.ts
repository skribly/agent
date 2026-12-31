/*
 * A headless run with a watchId tells the watch over sessions when it starts and ends, and hands over the lines of its
 * stream with the secrets hidden; a run without one says nothing. The child process, agents and projects are stand-ins.
 */
import { EventEmitter } from 'node:events'
import os from 'node:os'
import { PassThrough } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import type * as Agents from '../src/main/services/agents'
import { workFeed } from '../src/main/services/work-feed'

vi.mock('node:child_process', async (load) => ({
  ...(await load<object>()),
  spawn: () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      stdin: { end: () => undefined },
      kill: () => undefined
    })
    setImmediate(() => {
      child.emit('spawn')
      child.stdout.write('{"type":"tool_call","key":"secret"}\n{"half":')
      setImmediate(() => child.emit('close', 0))
    })
    return child
  }
}))
vi.mock('../src/main/services/agents', async (load) => ({
  ...(await load<typeof Agents>()),
  agentPath: () => '/bin/agent'
}))
vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [] }))
vi.mock('../src/main/services/trackers/env', () => ({ trackerEnv: async () => ({}) }))

const { runHeadless } = await import('../src/main/services/headless')

afterEach(() => workFeed.removeAllListeners())

const heard = (): unknown[] => {
  const all: unknown[] = []
  workFeed.on('start', (...told) => all.push(['start', ...told]))
  workFeed.on('line', (...told) => all.push(['line', ...told]))
  workFeed.on('end', (...told) => all.push(['end', ...told]))
  return all
}

const run = {
  agent: 'claude',
  cwd: os.tmpdir(),
  prompt: 'go',
  allowEdits: false,
  hide: (text: string) => text.replace('secret', '***')
} as const

it('tells the start, each whole line and the end of a watched run', async () => {
  const all = heard()
  await runHeadless({ ...run, watchId: 'chat' })
  expect(all).toEqual([
    ['start', 'chat', os.tmpdir()],
    ['line', 'chat', '{"type":"tool_call","key":"***"}'],
    ['end', 'chat']
  ])
})

it('says nothing about any other run', async () => {
  const all = heard()
  await runHeadless(run)
  expect(all).toEqual([])
})
