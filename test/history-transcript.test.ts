/*
 * Tests the opt-in transcript of a history session opened as a chat: the parser for Claude Code, Codex and Copilot
 * CLI lines, the tail read of a big file, and the refusals when the setting is off, the
 * session is not listed or the agent's history consent is missing.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() }, BrowserWindow: vi.fn<() => void>(), dialog: {} }))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [] }))
vi.mock('../src/main/services/pty', () => ({ createTerminal: async () => ({}) }))

import { readTail, transcriptOf } from '../src/main/services/session-history'
import { TRANSCRIPT_CHARS, importNote, parseTranscript } from '../src/shared/history-import'

const ID = '11111111-1111-4111-8111-111111111111'
const j = (o: unknown): string => JSON.stringify(o)
let dir: string

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-transcript-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('parseTranscript', () => {
  it('reads Claude Code user and agent text and skips meta, side chains, tools and boilerplate', () => {
    const lines = [
      j({ type: 'user', message: { content: '<command-name>/clear</command-name>' } }),
      j({ type: 'user', isMeta: true, message: { content: 'meta' } }),
      j({ type: 'user', message: { content: 'Fix the login test' } }),
      j({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'side' }] } }),
      j({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } }),
      j({ type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } }),
      'not json'
    ]
    expect(parseTranscript('claude', lines)).toEqual([
      { role: 'user', text: 'Fix the login test' },
      { role: 'agent', text: 'Done.' }
    ])
  })
  it('reads Codex response items and Copilot messages', () => {
    const codex = [
      j({ type: 'session_meta', payload: { cwd: '/p' } }),
      j({
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hi' }] }
      }),
      j({
        type: 'response_item',
        payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'yo' }] }
      }),
      j({ type: 'response_item', payload: { type: 'function_call', name: 'shell' } })
    ]
    expect(parseTranscript('codex', codex).map((m) => m.role)).toEqual(['user', 'agent'])
    const copilot = [
      j({ type: 'user.message', data: { content: 'a' } }),
      j({ type: 'assistant.message', data: { content: 'b' } }),
      j({ type: 'tool.execution_start', data: { content: 'c' } })
    ]
    expect(parseTranscript('copilot', copilot)).toEqual([
      { role: 'user', text: 'a' },
      { role: 'agent', text: 'b' }
    ])
    expect(parseTranscript('gemini', copilot)).toEqual([])
  })
  it('keeps the last messages and cuts long ones', () => {
    const lines = Array.from({ length: 50 }, (_, i) => j({ type: 'user.message', data: { content: `m${i}` } }))
    const out = parseTranscript('copilot', lines, 3)
    expect(out.map((m) => m.text)).toEqual(['m47', 'm48', 'm49'])
    const long = parseTranscript('copilot', [j({ type: 'user.message', data: { content: 'x'.repeat(9000) } })])
    expect(long[0].text).toHaveLength(TRANSCRIPT_CHARS + 1)
  })
  it('says how many messages were loaded', () => {
    const s = { branch: '' } as Parameters<typeof importNote>[0]
    expect(importNote(s, 2)).toContain('2')
    expect(importNote(s)).toContain('nie wczytała')
  })
})

describe('transcriptOf', () => {
  it('reads only the tail and drops the cut first line', () => {
    const file = path.join(dir, 'a.jsonl')
    const lines = Array.from({ length: 200 }, (_, i) => j({ type: 'user.message', data: { content: `line ${i}` } }))
    fs.writeFileSync(file, lines.join('\n'))
    const tail = readTail(file, 300)
    expect(tail.length).toBeLessThan(20)
    expect(tail.at(-1)).toContain('line 199')
    expect(() => JSON.parse(tail[0])).not.toThrow()
    expect(readTail(path.join(dir, 'missing'))).toEqual([])
  })
  it('refuses when the setting is off, the id is odd or the session is not listed', () => {
    const file = path.join(dir, 'b.jsonl')
    fs.writeFileSync(file, j({ type: 'user.message', data: { content: 'hello' } }))
    const files = new Map([[`copilot:${ID}`, file]])
    const yes = { claude: true, copilot: true }
    expect(() => transcriptOf(files, 'copilot', ID, false, yes)).toThrow(/wyłączone/)
    expect(() => transcriptOf(files, 'copilot', '../x', true, yes)).toThrow(/nie jest sesja/)
    expect(() => transcriptOf(files, 'claude', ID, true, yes)).toThrow(/Odśwież/)
    expect(transcriptOf(files, 'copilot', ID, true, yes)).toEqual([{ role: 'user', text: 'hello' }])
  })
  it('refuses a listed session once the consent for its agent is withdrawn or was never given', () => {
    const file = path.join(dir, 'c.jsonl')
    fs.writeFileSync(file, j({ type: 'user.message', data: { content: 'hello' } }))
    const files = new Map([[`copilot:${ID}`, file]])
    expect(() => transcriptOf(files, 'copilot', ID, true, { copilot: false })).toThrow(/zgody/)
    expect(() => transcriptOf(files, 'copilot', ID, true, {})).toThrow(/zgody/)
    expect(() => transcriptOf(files, 'copilot', ID, true, { claude: true })).toThrow(/zgody/)
  })
})
