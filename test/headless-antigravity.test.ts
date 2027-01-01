/*
 * A headless run of Antigravity that may not edit: a request for a short text starts in an empty folder, which is gone
 * afterwards, while a chat with a mode of its own starts in the folder of the project. The child process, agents,
 * projects and trackers are stand-ins.
 */
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as Agents from '../src/main/services/agents'

type Child = EventEmitter & { stdout: PassThrough; stderr: PassThrough }
const runs = vi.hoisted(() => [] as { cwd: string; child: unknown }[])

vi.mock('node:child_process', async (load) => ({
  ...(await load<object>()),
  spawn: (_file: string, args: string[], options: { cwd: string }) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      stdin: { end: () => undefined },
      kill: () => undefined
    })
    runs.push({ cwd: options.cwd, child })
    return child
  }
}))
vi.mock('../src/main/services/agents', async (load) => ({
  ...(await load<typeof Agents>()),
  agentPath: () => '/bin/agy'
}))
vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [] }))
vi.mock('../src/main/services/trackers/env', () => ({ trackerEnv: async () => ({}) }))

const { runHeadless } = await import('../src/main/services/headless')

const closeRun = () => (runs[0].child as Child).emit('close', 0)

afterEach(() => void (runs.length = 0))

describe('a headless run of Antigravity without edits', () => {
  it('asks for a short text in an empty folder and removes it', async () => {
    const result = runHeadless({ agent: 'antigravity', cwd: os.tmpdir(), prompt: 'hi', allowEdits: false })
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0].cwd).not.toBe(os.tmpdir())
    expect(fs.readdirSync(runs[0].cwd)).toEqual([])
    closeRun()
    await result
    expect(fs.existsSync(runs[0].cwd)).toBe(false)
  })

  it('keeps a supervised chat in the folder of the project', async () => {
    const result = runHeadless({
      agent: 'antigravity',
      cwd: os.tmpdir(),
      prompt: 'hi',
      allowEdits: false,
      permissionMode: 'supervised'
    })
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    expect(runs[0].cwd).toBe(os.tmpdir())
    closeRun()
    await result
  })
})
