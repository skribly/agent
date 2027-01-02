/*
 * Tests the rules of the agents' own chats in the agent panel: grouping by project, the messages said elsewhere, the name
 * of a Claude Code session, the read further back in a file full of tool results, links of cloud chats and the answers of
 * the claude command.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() }, BrowserWindow: vi.fn<() => void>(), dialog: {} }))
vi.mock('../src/main/services/projects', () => ({ listProjects: () => [], getProject: () => undefined }))
vi.mock('../src/main/services/pty', () => ({ createTerminal: async () => ({}) }))

import { parseCloudSend, parseLive } from '../src/main/services/claude-sessions'
import { TAIL_BYTES, parseClaudeName, readMessages } from '../src/main/services/session-history'
import { withGoal } from '../src/shared/chat-goal'
import { chatLabel, groupChats, newerMessages } from '../src/shared/agent-chats'
import { addCloudChat, cloudUrl, markSent, parseCloudRef, readCloudChats } from '../src/shared/cloud-chats'
import type { HistorySession } from '../src/shared/types'

const ID = '11111111-1111-4111-8111-111111111111'
const CLOUD = 'session_01MadeUpChatForTheTest'

const session = (n: number, project: string, extra: Partial<HistorySession> = {}): HistorySession => ({
  key: `claude:${n}`,
  agent: 'claude',
  id: ID,
  cwd: project,
  exists: true,
  project,
  projectName: project.split('/').at(-1) ?? '',
  branch: '',
  startedAt: n,
  endedAt: n,
  title: `chat ${n}`,
  resume: true,
  ...extra
})

describe('groupChats', () => {
  it('puts the open project first and the newest chat on top', () => {
    const groups = groupChats([session(1, '/w/a'), session(3, '/w/b'), session(2, '/w/a')], '/w/a/')
    expect(groups.map((g) => [g.name, g.current, g.sessions.map((s) => s.endedAt)])).toEqual([
      ['a', true, [2, 1]],
      ['b', false, [3]]
    ])
  })
  it('counts a worktree of Claude Code to its repository', () => {
    const groups = groupChats([
      session(1, '/w/a'),
      session(2, '/w/a/.claude/worktrees/x'),
      session(3, 'C:\\b\\.claude\\worktrees\\y')
    ])
    expect(groups.map((g) => [g.path, g.name, g.sessions.length])).toEqual([
      ['C:\\b', 'b', 1],
      ['/w/a', 'a', 2]
    ])
  })
  it('prefers the name of a session over its first line', () => {
    expect(chatLabel(session(1, '/w', { name: 'Timetable' }))).toBe('Timetable')
    expect(chatLabel(session(1, '/w'))).toBe('chat 1')
  })
})

const u = (text: string) => ({ role: 'user' as const, text })
const a = (text: string) => ({ role: 'agent' as const, text })

describe('newerMessages', () => {
  it('adds only what came after the last known turn', () => {
    expect(newerMessages([u('one'), a('1')], [u('one'), a('1'), a('1b'), u('two'), a('2')])).toEqual([u('two'), a('2')])
  })
  it('adds the answer when the chat has none yet', () => {
    expect(newerMessages([u('one')], [u('one'), a('1')])).toEqual([a('1')])
  })
  it('finds a message that was sent with a goal or is cut in the file', () => {
    const goal = { text: 'Ship it\n\nsoon', status: 'active' as const }
    const long = 'x'.repeat(5000)
    const later = [a('1'), u('two'), a('2')]
    expect(newerMessages([u('one'), a('1')], [u(withGoal('one', goal)), ...later])).toEqual(later.slice(1))
    expect(newerMessages([u(long), a('1')], [u(`${long.slice(0, 4000)}…`), ...later])).toEqual(later.slice(1))
  })
  it('adds nothing when the last turn is the newest or is not found', () => {
    expect(newerMessages([u('two'), a('2')], [u('one'), a('1'), u('two'), a('2')])).toEqual([])
    expect(newerMessages([u('else'), a('x')], [u('one'), a('1')])).toEqual([])
    expect(newerMessages([], [u('one'), a('1')])).toEqual([])
  })
})

describe('the files of Claude Code', () => {
  let dir: string
  beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-agent-chats-'))))
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('takes the newest name and prefers the one the person gave', () => {
    const generated = ['one', 'two'].map((aiTitle) => JSON.stringify({ type: 'ai-title', aiTitle }))
    expect(parseClaudeName(generated)).toBe('two')
    expect(parseClaudeName([JSON.stringify({ type: 'custom-title', customTitle: 'mine' }), ...generated])).toBe('mine')
    expect(parseClaudeName(['{"type":"user","message":"ai-title"}', 'broken "ai-title"'])).toBe('')
  })
  it('reads further back when tool results fill the end of the file', () => {
    const file = path.join(dir, 'x.jsonl')
    const noise = JSON.stringify({
      type: 'user',
      message: { content: [{ type: 'tool_result', content: 'x'.repeat(1000) }] }
    })
    const first = JSON.stringify({ type: 'user', message: { content: 'Early question' } })
    fs.writeFileSync(file, [first, ...Array.from({ length: TAIL_BYTES / 500 }, () => noise)].join('\n'))
    expect(readMessages('claude', file)).toEqual([{ role: 'user', text: 'Early question' }])
  })
})

describe('cloud chats', () => {
  it('reads an id from a link or an id and refuses everything else', () => {
    expect(parseCloudRef(` https://claude.ai/code/${CLOUD}?from=cli&m=0 `)).toBe(CLOUD)
    expect(parseCloudRef(`claude.ai/code/${CLOUD}`)).toBe(CLOUD)
    expect(parseCloudRef('cse_01MadeUpChat')).toBe('cse_01MadeUpChat')
    for (const bad of ['', '--help', `https://claude.ai.example.com/code/${CLOUD}`, `${CLOUD};ls`, ID])
      expect(parseCloudRef(bad)).toBeUndefined()
    expect(cloudUrl(CLOUD)).toBe(`https://claude.ai/code/${CLOUD}`)
  })
  it('keeps one entry per chat and drops broken ones from the saved list', () => {
    const list = addCloudChat(markSent(addCloudChat([], CLOUD, ' Night  build '), CLOUD, 5), CLOUD, '')
    expect(list).toEqual([{ id: CLOUD, name: 'Night build', sentAt: 5 }])
    expect(readCloudChats(JSON.stringify([...list, ...list, { id: '-p' }, null]))).toEqual(list)
    expect(readCloudChats('broken')).toEqual([])
  })
  it('reads the answers of the claude command', () => {
    const list = [{ sessionId: ID, status: 'busy' }, { sessionId: 'x', status: 'idle' }, { cwd: '/' }, null]
    expect(parseLive(JSON.stringify(list))).toEqual({ [ID]: 'busy' })
    expect(parseLive('unknown command')).toEqual({})
    expect(parseCloudSend(0, '{"ok":true,"session_id":"x"}', '')).toEqual({ ok: true })
    expect(parseCloudSend(1, '{"ok":false,"error":"archived"}', '')).toEqual({ ok: false, error: 'archived' })
    expect(parseCloudSend(1, '', 'Not signed in\nmore')).toEqual({ ok: false, error: 'Not signed in' })
  })
})
