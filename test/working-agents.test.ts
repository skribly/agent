/*
 * Tests which agents the question "Stop every agent?" lists: panes and chats in a turn, each with its folder and the
 * messages of a chat that would no longer be sent, and none that waits for a decision, is done or is a plain shell.
 */
import { describe, expect, it } from 'vitest'
import { workingAgents } from '../src/renderer/src/lib/working-agents'
import type { Chat } from '../src/renderer/src/store/chats'
import type { TerminalInfo } from '../src/shared/types'

const pane = (id: string, extra: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id,
  kind: 'claude',
  agent: 'claude',
  title: `Pane ${id}`,
  cwd: '/work/shop',
  status: 'working',
  seen: true,
  startedAt: '2026-12-31T10:00:00.000Z',
  ...extra
})
const chat = (id: string, extra: Partial<Chat> = {}): Chat => ({
  id,
  agent: 'codex',
  cwd: 'C:\\work\\api\\',
  title: `Chat ${id}`,
  busy: true,
  messages: [],
  allowEdits: false,
  ...extra
})

describe('the agents that work now', () => {
  it('are the panes in a turn, over ACP too, and the chats with a running answer', () => {
    const found = workingAgents(
      [
        pane('a', { name: 'tests' }),
        pane('b', { kind: 'custom:mine', agent: undefined }),
        pane('c', { kind: 'shell', agent: undefined, acp: { agentId: 'fake', name: 'Fake' } }),
        pane('blocked', { status: 'blocked' }),
        pane('done', { status: 'done' }),
        pane('shell', { kind: 'shell', agent: undefined }),
        pane('hidden', { hidden: true })
      ],
      [chat('d', { queue: [{ text: 'next', files: [] }] }), chat('quiet', { busy: false })]
    )
    expect(found).toEqual([
      { id: 'a', agent: 'claude', title: '@tests', cwd: '/work/shop', folder: 'shop', queued: 0 },
      { id: 'b', agent: 'custom:mine', title: 'Pane b', cwd: '/work/shop', folder: 'shop', queued: 0 },
      { id: 'c', agent: 'shell', title: 'Pane c', cwd: '/work/shop', folder: 'shop', queued: 0 },
      { id: 'd', agent: 'codex', title: 'Chat d', cwd: 'C:\\work\\api\\', folder: 'api', queued: 1 }
    ])
  })
})
