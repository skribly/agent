/*
 * Files dropped on a session row, against a stubbed bridge: they wait for the composer of a chat or an ACP pane and are
 * taken once, an agent in a terminal gets the paths as a paste without Enter, and nothing is typed into an agent that
 * starts or asks a question, into a plain shell, or from a name with control characters.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Drop from '../src/renderer/src/lib/session-drop'
import type { useComposerFiles as Files } from '../src/renderer/src/store/composer-files'
import type { TerminalInfo } from '../src/shared/types'

const written: unknown[][] = []
let drop: typeof Drop
let files: typeof Files

const terminal = (patch: Partial<TerminalInfo> = {}): TerminalInfo =>
  ({ id: 't', kind: 'claude', agent: 'claude', status: 'idle', cwd: '/work', title: 'Agent', ...patch }) as TerminalInfo

beforeEach(async () => {
  vi.resetModules()
  written.length = 0
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false, addEventListener: () => undefined }),
    skribly: {
      platform: 'linux',
      on: () => () => undefined,
      invoke: async (method: string, ...args: unknown[]) => void (method === 'termWrite' && written.push(args))
    }
  })
  drop = await import('../src/renderer/src/lib/session-drop')
  files = (await import('../src/renderer/src/store/composer-files')).useComposerFiles
})

afterEach(() => vi.unstubAllGlobals())

describe('files dropped on a session row', () => {
  it('wait for the composer of the chat, once each, and are taken once', () => {
    drop.giveFiles('chat-a', undefined, ['/a.txt', '/b.txt'])
    drop.giveFiles('chat-a', undefined, ['/b.txt', '/c.txt'])
    drop.giveFiles('chat-b', undefined, ['/d.txt'])
    expect(files.getState().claim('chat-a')).toEqual(['/a.txt', '/b.txt', '/c.txt'])
    expect(files.getState().claim('chat-a')).toEqual([])
    expect(files.getState().waiting).toEqual({ 'chat-b': ['/d.txt'] })
  })

  it('wait for the composer of an ACP pane too', () => {
    drop.giveFiles('t', terminal({ acp: { agentId: 'x', name: 'X' } }), ['/a.txt'])
    expect(files.getState().waiting).toEqual({ t: ['/a.txt'] })
    expect(written).toEqual([])
  })

  it('are pasted into an agent terminal without Enter, in quotes when a name has a space', async () => {
    drop.giveFiles('t', terminal(), ['/a.txt', '/my file.txt'])
    await vi.waitFor(() => expect(written).toHaveLength(1))
    expect(written[0]).toEqual(['t', '\u001b[200~/a.txt "/my file.txt" \u001b[201~'])
  })

  it('are not typed while the agent starts or asks a question', async () => {
    drop.giveFiles('t', terminal({ status: 'blocked' }), ['/a.txt'])
    drop.giveFiles('t', terminal({ status: 'starting' }), ['/a.txt'])
    await Promise.resolve()
    expect(written).toEqual([])
  })

  it('are refused when a name could end the paste', async () => {
    drop.giveFiles('t', terminal(), ['/a\u001b[201~\r.txt'])
    await Promise.resolve()
    expect(written).toEqual([])
  })

  it('are taken only by a live session that has a composer', () => {
    expect(drop.takesFiles(terminal())).toBe(true)
    expect(
      drop.takesFiles(terminal({ kind: 'acp' as never, agent: undefined, acp: { agentId: 'x', name: 'X' } }))
    ).toBe(true)
    expect(drop.takesFiles(terminal({ status: 'exited' }))).toBe(false)
    expect(drop.takesFiles(terminal({ kind: 'shell', agent: undefined }))).toBe(false)
    expect(drop.takesFiles(undefined)).toBe(false)
  })
})
