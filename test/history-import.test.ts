/*
 * Tests opening a past agent session from the history as an in-app chat.
 */
import { describe, expect, it } from 'vitest'
import { canOpenInChat, importNote, importTitle, readTarget } from '../src/shared/history-import'
import type { HistorySession } from '../src/shared/types'

const s = (over: Partial<HistorySession> = {}): HistorySession => ({
  key: 'k',
  agent: 'claude',
  id: '0b6f2a52-1c1e-4c8e-9a4e-3f1f2b9d0c11',
  cwd: '/p',
  exists: true,
  project: '/p',
  projectName: 'p',
  branch: 'feat/x',
  startedAt: 0,
  endedAt: 0,
  title: 'secret first line',
  resume: true,
  ...over
})

describe('history import', () => {
  it('opens only resumable sessions of chat agents with a folder', () => {
    expect(canOpenInChat(s())).toBe(true)
    expect(canOpenInChat(s({ exists: false }))).toBe(false)
    expect(canOpenInChat(s({ resume: false }))).toBe(false)
    expect(canOpenInChat(s({ agent: 'gemini' }))).toBe(false)
    expect(canOpenInChat(s({ cwd: '' }))).toBe(false)
  })
  it('keeps the first line out of the chat', () => {
    expect(importTitle('Claude Code', s().id)).toBe('Claude Code · 0b6f2a52')
    expect(importNote(s())).not.toContain('secret')
    expect(importNote(s())).toContain('feat/x')
  })
  it('reads the saved target', () => {
    expect(readTarget('chat')).toBe('chat')
    expect(readTarget(null)).toBe('terminal')
    expect(readTarget('x')).toBe('terminal')
  })
})
