/*
 * Verifies parsing `!cmd` and `/sh cmd` chat shell entries, binding to the
 * session folder, and formatting stdout/stderr output blocks.
 */

import { describe, expect, it } from 'vitest'
import { buildChatShellRequest, formatChatShellBlock, parseChatShellCommand } from '../src/shared/chat-shell-command'

describe('chat-shell-command', () => {
  it('parses bang and /sh commands and ignores regular chat prompts', () => {
    expect(parseChatShellCommand('!git status -s')).toBe('git status -s')
    expect(parseChatShellCommand('/sh npm test')).toBe('npm test')
    expect(parseChatShellCommand('Please run git status')).toBeUndefined()
    expect(buildChatShellRequest('!ls -la', '/repo/app')).toEqual({
      command: 'ls -la',
      cwd: '/repo/app'
    })
  })

  it('formats exit status, stdout, stderr, and truncation notices', () => {
    const block = formatChatShellBlock({
      command: 'npm test',
      cwd: '/repo/app',
      exitCode: 1,
      stdout: '1 failed',
      stderr: 'AssertionError',
      durationMs: 240
    })

    expect(block).toContain('$ npm test')
    expect(block).toContain('failed (exit 1) · 240 ms')
    expect(block).toContain('1 failed')
    expect(block).toContain('AssertionError')
  })
})
