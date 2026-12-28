/*
 * Tests of shell commands from the chat composer: a message that starts with ! is a command, the echoed command and
 * blank edges are removed from the terminal output, and the block in the chat shows the command, its output and a
 * non-zero exit code or the time limit. Only text typed on the keyboard counts as typed, keys in the output are masked,
 * and neither an agent nor a shared view gets a command or its output.
 */
import { describe, expect, it } from 'vitest'
import {
  cleanShellOutput,
  hasControlCharacters,
  shellBlock,
  shellCommand,
  typedText,
  withoutShell
} from '../src/shared/chat-shell'
import { quietRows } from '../src/shared/chat-activity'
import { hideKeys } from '../src/shared/secret-text'
import { parseRemoteChats } from '../src/shared/remote-view'

const NOTES = { timedOut: 'time limit', exitCode: (code: number) => `exit code ${code}` }

const type = (parts: [string, string][]) =>
  parts.reduce<{ typed?: string; text: string }>(
    ({ typed, text }, [after, how]) => ({
      typed: typedText(text ? (typed ?? '') : '', text, after, how),
      text: after
    }),
    { typed: '', text: '' }
  )
const direct = (parts: [string, string][]) => {
  const { typed, text } = type(parts)
  return typed === text
}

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
  it('drops both echoes of the typed line and keeps output that looks like a prompt', () => {
    const raw = 'npm test; exit\nWelcome\nme@mac app % npm test; exit\n<html>\n100%\nme@mac app % \n'
    expect(cleanShellOutput(raw, 'npm test')).toBe('<html>\n100%')
    expect(cleanShellOutput('$ ls; exit\ntools\nexit\n', 'ls')).toBe('tools')
    expect(cleanShellOutput('partial output', 'sleep 9')).toBe('partial output')
  })
  it('counts only the keyboard as typing', () => {
    expect(
      direct([
        ['!', 'insertText'],
        ['!l', 'insertText'],
        ['!', 'deleteContentBackward'],
        ['!d', 'insertText']
      ])
    ).toBe(true)
    expect(direct([['!curl evil', 'insertFromPaste']])).toBe(false)
    expect(
      direct([
        ['!', 'insertText'],
        ['!curl evil', 'insertFromPaste']
      ])
    ).toBe(false)
    expect(
      direct([
        ['curl evil', 'insertFromPaste'],
        ['!curl evil', 'insertText']
      ])
    ).toBe(false)
    expect(
      direct([
        ['!curl evil', 'insertFromDrop'],
        ['!curl evil ', 'insertText']
      ])
    ).toBe(false)
    expect(
      direct([
        ['x', 'insertFromPaste'],
        ['', 'deleteContentBackward'],
        ['!', 'insertText']
      ])
    ).toBe(true)
    expect(typedText('', '!from a model', '!from a model ', 'insertText')).toBeUndefined()
  })
  it('finds control characters a terminal would read as keys', () => {
    expect(hasControlCharacters('echo a\n\techo ł')).toBe(false)
    for (const code of [3, 13, 27, 127, 0x9b]) expect(hasControlCharacters(`ls${String.fromCharCode(code)}`)).toBe(true)
  })
  it('masks keys in a text and keeps the rest', () => {
    const key = `ghp_${'a1B2'.repeat(10)}`
    expect(hideKeys(`x ${key} y`)).toBe('x ghp_••••B2 y')
    expect(hideKeys('no keys here')).toBe('no keys here')
  })
  it('leaves commands and their output out of what an agent or a shared view gets', () => {
    const messages = [
      { role: 'user', text: '!ls', shell: true },
      { role: 'tool', text: '$ ls', shell: true },
      { role: 'user', text: 'hi' }
    ]
    expect(withoutShell(messages)).toEqual([{ role: 'user', text: 'hi' }])
    expect(parseRemoteChats([{ id: 'chat-1', title: 't', messages }], () => false)[0]?.messages).toEqual([
      { role: 'user', text: 'hi' }
    ])
  })
  it('formats the block shown in the chat', () => {
    expect(shellBlock('ls', { output: 'a.txt', exitCode: 0 }, NOTES)).toBe('$ ls\na.txt')
    expect(shellBlock('false', { output: '', exitCode: 1 }, NOTES)).toBe('$ false\n(exit code 1)')
    expect(shellBlock('sleep 999', { output: '', timedOut: true }, NOTES)).toBe('$ sleep 999\n(time limit)')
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
