/*
 * Tests of shell commands from the chat composer: a message that starts with ! is a command, the echoed command and
 * blank edges are removed from the terminal output, and the block in the chat shows the command, its output and a
 * non-zero exit code or the time limit.
 */
import { describe, expect, it } from 'vitest'
import { cleanShellOutput, shellBlock, shellCommand } from '../src/shared/chat-shell'
import { quietRows } from '../src/shared/chat-activity'

describe('shell commands from the chat', () => {
  it('reads a command after !', () => {
    expect(shellCommand('! ls -la')).toBe('ls -la')
    expect(shellCommand('  !git status ')).toBe('git status')
    expect(shellCommand('!')).toBeUndefined()
    expect(shellCommand('hello !ls')).toBeUndefined()
    expect(shellCommand('!= x')).toBeUndefined()
  })
  it('cleans the terminal output', () => {
    expect(cleanShellOutput('\n$ ls\na.txt\nb.txt\n$ \n', 'ls')).toBe('a.txt\nb.txt')
  })
  it('formats the block shown in the chat', () => {
    expect(shellBlock('ls', { output: 'a.txt', exitCode: 0 })).toBe('$ ls\na.txt')
    expect(shellBlock('false', { output: '', exitCode: 1 })).toBe('$ false\n(kod wyjścia 1)')
    expect(shellBlock('sleep 999', { output: '', timedOut: true })).toBe('$ sleep 999\n(przerwane po limicie czasu)')
  })
  it('keeps the output visible when the agent work is hidden', () => {
    const rows = quietRows([
      { role: 'tool', text: 'read' },
      { role: 'tool', text: '$ ls', shell: true },
      { role: 'tool', text: 'edit' }
    ])
    expect(rows).toEqual([
      { kind: 'tools', from: 0, count: 1 },
      { kind: 'message', index: 1 },
      { kind: 'tools', from: 2, count: 1 }
    ])
  })
})
