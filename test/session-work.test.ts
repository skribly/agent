/*
 * Tests of reading what an agent does from its records: the commands, the changed files and the results of Claude Code,
 * Codex, Cursor and the Agent Client Protocol, refusals that are no errors, and lines that say nothing.
 */
import { describe, expect, it } from 'vitest'
import { workOfAcp, workOfLine } from '../src/shared/session-work'

const at = '2026-12-31T10:00:00.000Z'
const ms = Date.parse(at)
const read = (value: unknown) => workOfLine(JSON.stringify(value))

const use = (id: string, name: string, input: unknown) =>
  read({ type: 'assistant', timestamp: at, message: { content: [{ type: 'tool_use', id, name, input }] } })
const back = (id: string, content: unknown, is_error?: boolean) =>
  read({
    type: 'user',
    timestamp: at,
    message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] }
  })
const codex = (payload: unknown) => read({ type: 'response_item', timestamp: at, payload })
const call = (name: string, args: unknown) =>
  codex({ type: 'function_call', name, call_id: 'c', arguments: JSON.stringify(args) })
const output = (value: unknown) => codex({ type: 'function_call_output', call_id: 'c', output: value })
const cursor = (subtype: string, tool_call: unknown) => read({ type: 'tool_call', subtype, call_id: 'c', tool_call })
const shell = (result: unknown) => ({ shellToolCall: { args: { command: 'npm test' }, result } })

describe('the records of Claude Code', () => {
  it('gives commands and changed files with the time of the line', () => {
    expect(use('1', 'Bash', { command: 'npm test' })).toEqual([{ t: 'command', id: '1', command: 'npm test', at: ms }])
    expect(use('2', 'Edit', { file_path: '/p/a.ts', old_string: 'x' })).toEqual([
      { t: 'edit', id: '2', files: ['/p/a.ts'], at: ms }
    ])
    expect(use('3', 'NotebookEdit', { notebook_path: '/p/n.ipynb' })).toMatchObject([{ files: ['/p/n.ipynb'] }])
    expect(use('4', 'Read', { file_path: '/p/a.ts' })).toEqual([])
    expect(use('5', 'Edit', {})).toEqual([])
  })

  it('tells an error from a refusal of the person', () => {
    expect(back('1', 'fine')).toEqual([{ t: 'result', id: '1', outcome: 'ok', at: ms }])
    expect(back('1', 'Exit code 1\nboom', true)).toMatchObject([{ outcome: 'failed' }])
    expect(back('1', "The user doesn't want to proceed with this tool use.", true)).toMatchObject([
      { outcome: 'refused' }
    ])
    expect(back('1', [{ type: 'text', text: '[Request interrupted by user]' }], true)).toMatchObject([
      { outcome: 'refused' }
    ])
  })
})

describe('the records of Codex', () => {
  it('reads a command in every form it is written in', () => {
    expect(call('shell', { command: ['bash', '-lc', 'npm test'] })).toMatchObject([{ command: 'npm test' }])
    expect(call('shell', { command: ['git', 'status'] })).toMatchObject([{ command: 'git status' }])
    expect(call('shell_command', { command: 'npm test' })).toMatchObject([{ command: 'npm test' }])
    expect(call('exec_command', { cmd: 'npm test' })).toMatchObject([{ command: 'npm test' }])
    expect(call('update_plan', { plan: [] })).toEqual([])
  })

  it('reads the files of a patch, as a tool and inside a command', () => {
    const patch =
      '*** Begin Patch\n*** Update File: src/a.ts\n@@\n*** Move to: src/b.ts\n*** Add File: c.ts\n*** End Patch'
    const files = ['src/a.ts', 'src/b.ts', 'c.ts']
    expect(codex({ type: 'custom_tool_call', name: 'apply_patch', call_id: 'c', input: patch })).toMatchObject([
      { t: 'edit', files }
    ])
    expect(call('shell', { command: ['bash', '-lc', `apply_patch <<'EOF'\n${patch}\nEOF`] })).toMatchObject([
      { t: 'edit', files }
    ])
  })

  it('takes the exit code from the output and says nothing without one', () => {
    expect(output(JSON.stringify({ output: '', metadata: { exit_code: 1 } }))).toMatchObject([{ outcome: 'failed' }])
    expect(output('Exit code: 0\nWall time: 1 s')).toMatchObject([{ outcome: 'ok' }])
    expect(output('Chunk ID: 1\nProcess exited with code 2\nOutput:')).toMatchObject([{ outcome: 'failed' }])
    expect(output('Process running with session ID 4')).toEqual([])
    expect(output('exec command rejected by user')).toMatchObject([{ outcome: 'refused' }])
  })

  it('reads the events of codex exec once an item is complete', () => {
    const item = { id: 'i', type: 'command_execution', command: "/bin/bash -lc 'npm test'", exit_code: 1 }
    expect(read({ type: 'item.started', item })).toEqual([])
    expect(read({ type: 'item.completed', item })).toEqual([
      { t: 'command', id: 'i', command: 'npm test' },
      { t: 'result', id: 'i', outcome: 'failed' }
    ])
    const change = { id: 'f', type: 'file_change', changes: [{ path: '/p/a.ts', kind: 'update' }], status: 'completed' }
    expect(read({ type: 'item.completed', item: change })).toEqual([
      { t: 'edit', id: 'f', files: ['/p/a.ts'] },
      { t: 'result', id: 'f', outcome: 'ok' }
    ])
  })
})

describe('the tool calls of Cursor', () => {
  it('gives a finished command and a written file', () => {
    expect(cursor('started', shell(undefined))).toEqual([])
    expect(cursor('completed', shell({ success: { exitCode: 0 } }))).toMatchObject([
      { t: 'command', command: 'npm test' },
      { outcome: 'ok' }
    ])
    expect(cursor('completed', shell({ failure: { exitCode: 1 } }))[1]).toMatchObject({ outcome: 'failed' })
    expect(cursor('completed', shell({ rejected: {} }))[1]).toMatchObject({ outcome: 'refused' })
    expect(cursor('completed', { writeToolCall: { args: { path: 'a.ts' }, result: { success: {} } } })).toMatchObject([
      { t: 'edit', files: ['a.ts'] },
      { outcome: 'ok' }
    ])
    expect(cursor('completed', { readToolCall: { args: { path: 'a.ts' } } })).toEqual([])
  })
})

describe('a session/update of the Agent Client Protocol', () => {
  it('gives commands, changed files and results', () => {
    const base = { sessionUpdate: 'tool_call', toolCallId: 't' }
    expect(workOfAcp({ ...base, kind: 'execute', title: '`npm test`', status: 'pending' })).toEqual([
      { t: 'command', id: 't', command: 'npm test' }
    ])
    expect(
      workOfAcp({ ...base, kind: 'execute', title: 'Run tests', rawInput: { command: 'npm test' } })
    ).toMatchObject([{ command: 'npm test' }])
    expect(
      workOfAcp({
        ...base,
        kind: 'edit',
        status: 'completed',
        locations: [{ path: '/p/a.ts' }],
        content: [
          { type: 'diff', path: '/p/a.ts' },
          { type: 'diff', path: '/p/b.ts' }
        ]
      })
    ).toEqual([
      { t: 'edit', id: 't', files: ['/p/a.ts', '/p/b.ts'] },
      { t: 'result', id: 't', outcome: 'ok' }
    ])
    const update = { sessionUpdate: 'tool_call_update', toolCallId: 't' }
    expect(workOfAcp({ ...update, status: 'failed' })).toEqual([{ t: 'result', id: 't', outcome: 'failed' }])
    expect(workOfAcp({ ...update, status: 'completed', rawOutput: { exitCode: 2 } })).toMatchObject([
      { outcome: 'failed' }
    ])
    expect(workOfAcp({ ...base, kind: 'read', title: 'a.ts', locations: [{ path: '/p/a.ts' }] })).toEqual([])
    expect(workOfAcp({ sessionUpdate: 'agent_message_chunk' })).toEqual([])
  })
})

it('gives nothing for a line that is damaged or about something else', () => {
  expect(workOfLine('{"type":"assistant","tool_use"')).toEqual([])
  expect(workOfLine('[{"tool_use":1}]')).toEqual([])
  expect(workOfLine('null tool_use')).toEqual([])
  expect(read({ type: 'user', message: { content: 'tool_use in a text' } })).toEqual([])
  expect(read({ type: 'assistant', message: { content: [null, 'tool_use'] } })).toEqual([])
})
