/*
 * Antigravity in a chat: the stream of `agy` as chat events, the arguments of a first and a next message, the answer of
 * a run that streamed none, and the message about a step that was skipped because nobody could be asked. The agent is a
 * stand-in script, so no account is needed.
 */
import { EventEmitter } from 'node:events'
import os from 'node:os'
import { PassThrough } from 'node:stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatEvent } from '../src/shared/types'
import type * as Agents from '../src/main/services/agents'

const child = vi.hoisted(() => ({ out: [] as string[], err: '', args: [] as string[] }))

vi.mock('node:child_process', async (load) => ({
  ...(await load<object>()),
  spawn: (_file: string, args: string[]) => {
    child.args = args
    const fake = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      stdin: { end: () => undefined },
      kill: () => undefined
    })
    setImmediate(() => {
      fake.emit('spawn')
      fake.stderr.write(child.err)
      fake.stdout.write(child.out.join('\n') + '\n')
      setImmediate(() => fake.emit('close', 0))
    })
    return fake
  }
}))
vi.mock('../src/main/services/agents', async (load) => ({
  ...(await load<typeof Agents>()),
  agentPath: () => '/bin/agy'
}))
vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [] }))
vi.mock('../src/main/services/trackers/env', () => ({ trackerEnv: async () => ({}) }))

const { parseLine, runHeadless } = await import('../src/main/services/headless')
const { REFUSAL_HINT } = await import('../src/main/services/antigravity-stream')

const step = (value: object) => JSON.stringify({ event: 'step_update', step_update: value })
const init = JSON.stringify({ event: 'init', conversation_id: 'c-1', init: { model: 'gemini' } })
const result = (value: object) =>
  JSON.stringify({ event: 'result', result: { conversation_id: 'c-1', status: 'SUCCESS', ...value } })
const command = (error?: object) =>
  step({
    state: 'DONE',
    step_type: 'tool',
    tool_name: 'run_command',
    tool_info: { parameters: { CommandLine: 'npm test' }, error }
  })

const ask = async (opts: object = {}) => {
  const events: ChatEvent[] = []
  const done = await runHeadless({
    agent: 'antigravity',
    cwd: os.tmpdir(),
    prompt: 'go',
    allowEdits: true,
    onEvent: (event) => events.push(event),
    ...opts
  })
  return { ...done, events }
}

beforeEach(() => Object.assign(child, { out: [], err: '', args: [] }))

describe('the lines of the stream', () => {
  it('gives the conversation, the parts of the answer and a tool once', () => {
    expect(parseLine(init)).toEqual([{ t: 'init', model: 'gemini', sessionId: 'c-1' }])
    expect(parseLine(step({ state: 'ACTIVE', step_type: 'agent_response', text_delta: 'Done' }))).toEqual([
      { t: 'text', text: 'Done' }
    ])
    expect(parseLine(step({ state: 'ACTIVE', step_type: 'tool', tool_name: 'run_command' }))).toEqual([])
    expect(parseLine(command())).toEqual([{ t: 'tool', name: 'run_command', detail: 'npm test' }])
    expect(parseLine(step({ state: 'DONE', step_type: 'checkpoint' }))).toEqual([])
  })

  it('tells a failed run and hides secrets in it', () => {
    const line = result({ status: 'ERROR', error: { message: 'quota for key-1' } })
    expect(parseLine(line, (text) => text.replace('key-1', '***'))).toEqual([
      { t: 'error', message: 'quota for ***' },
      { t: 'done', sessionId: 'c-1' }
    ])
  })
})

describe('a chat with Antigravity', () => {
  it('asks for the stream and keeps the conversation for the next message', async () => {
    child.out = [
      init,
      step({ state: 'DONE', step_type: 'agent_response', text_delta: 'Hi' }),
      result({ response: 'Hi' })
    ]
    const first = await ask()
    expect(child.args).toEqual(['-p', 'go', '--output-format', 'stream-json', '--mode', 'accept-edits'])
    expect(first).toMatchObject({ text: 'Hi', sessionId: 'c-1' })

    await ask({ sessionId: first.sessionId, permissionMode: 'auto', addDirs: ['/a', '/b'] })
    expect(child.args.join(' ')).toBe(
      '--add-dir /a --add-dir /b -p go --output-format stream-json --mode auto --conversation c-1'
    )
  })

  it('keeps the conversation of a run that was cut off', async () => {
    child.out = [init]
    expect((await ask()).sessionId).toBe('c-1')
  })

  it('takes the answer from the result when none was streamed', async () => {
    child.out = [init, result({ response: 'Whole answer' })]
    expect((await ask()).text).toBe('Whole answer')
  })

  it('gives the clean answer, without the remarks between the steps', async () => {
    const remark = step({ state: 'DONE', step_type: 'agent_response', text_delta: 'I check the diff first.' })
    child.out = [init, remark, command(), result({ response: 'feat: add login' })]
    expect((await ask()).text).toBe('feat: add login')
  })

  it('counts a run that the agent reports as failed as a failure, whatever the exit code', async () => {
    const part = step({ state: 'DONE', step_type: 'agent_response', text_delta: 'I start.' })
    child.out = [init, part, result({ status: 'ERROR', error: { message: 'quota' } })]
    const run = await ask()
    expect(run).toMatchObject({ code: 1, text: '' })
    expect(run.events).toContainEqual({ t: 'error', message: 'quota' })
  })

  it('does not take an error of the system for a missing consent', async () => {
    child.out = [
      init,
      command({ type: 'TOOL_ERROR', message: 'open /etc/shadow: permission denied' }),
      result({ response: 'ok' })
    ]
    child.err = 'EACCES: permission denied, open cache'
    expect((await ask()).events.filter((event) => event.t === 'error')).toEqual([])
  })

  it('says once that a step was skipped for want of a consent', async () => {
    child.out = [
      init,
      command({ type: 'PERMISSION_DENIED', message: 'not approved' }),
      command({ type: 'PERMISSION_DENIED' })
    ]
    child.err =
      'a tool required the "command" permission that headless mode cannot prompt for, so it was auto-denied. Add an allow-rule under permissions.allow'
    const skipped = (await ask()).events.filter((event) => event.t === 'error')
    expect(skipped).toEqual([{ t: 'error', message: REFUSAL_HINT }])

    child.out = [init, result({ response: 'ok' })]
    expect((await ask()).events).toContainEqual({ t: 'error', message: REFUSAL_HINT })
  })
})
