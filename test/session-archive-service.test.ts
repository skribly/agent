/*
 * Tests the archive of terminal sessions in the main process with a stubbed terminal service and an in-memory data
 * folder: what may be archived, the order of saving and closing, the resume request of a restore, a failed or doubled
 * restore, removing a record, and the sessions the history leaves out.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalCreate, TerminalInfo } from '../src/shared/types'
import type * as Mod from '../src/main/services/session-archive'
import type * as Park from '../src/main/services/session-park'

const files = new Map<string, unknown>()
const live = new Map<string, TerminalInfo>()
const log: string[] = []
let fail: string | undefined

vi.mock('../src/main/store', () => ({
  readJson: <T>(name: string, fallback: T): T => (files.has(name) ? (files.get(name) as T) : fallback),
  writeJson: <T>(name: string, value: T): T => {
    log.push(`write ${name}`)
    files.set(name, JSON.parse(JSON.stringify(value)))
    return value
  }
}))
vi.mock('../src/main/bus', () => ({ emit: () => undefined }))
vi.mock('../src/main/services/agents', () => ({
  isCustomKind: (kind: string) => kind.startsWith('custom:'),
  customAgent: (kind: string) =>
    kind === 'custom:mine'
      ? { id: 'mine', name: 'Mine', command: 'mine', resumeArgs: ['--resume', '{id}'] }
      : undefined,
  agentSpec: (id: string) => ({ name: id, resumeArgs: id === 'goose' ? undefined : (s: string) => ['--resume', s] })
}))

const started: { opts: TerminalCreate; extra: { hint?: string } }[] = []
vi.mock('../src/main/services/pty', () => ({
  getTerminal: (id: string) => live.get(id),
  listTerminals: () => [...live.values()],
  killTerminal: (id: string) => {
    log.push(`kill ${id}`)
    live.delete(id)
  },
  createTerminal: async (opts: TerminalCreate, extra: { hint?: string }) => {
    await Promise.resolve()
    if (fail) throw new Error(fail)
    started.push({ opts, extra })
    const info = { ...opts, id: opts.id as string, status: 'starting', startedAt: '', seen: false } as TerminalInfo
    live.set(info.id, info)
    return info
  }
}))

let svc: typeof Mod
let parks: typeof Park

const open = (patch: Partial<TerminalInfo> = {}): string => {
  const info = {
    id: 't1',
    kind: 'claude',
    agent: 'claude',
    title: 'Claude Code',
    cwd: '/work/shop',
    projectId: 'p1',
    status: 'idle',
    startedAt: '',
    seen: true,
    agentSession: 'abc-123',
    ...patch
  } as TerminalInfo
  live.set(info.id, info)
  return info.id
}

beforeEach(async () => {
  files.clear()
  live.clear()
  log.length = 0
  started.length = 0
  fail = undefined
  vi.resetModules()
  parks = await import('../src/main/services/session-park')
  svc = await import('../src/main/services/session-archive')
})

describe('archiving a terminal session', () => {
  it('saves the record before it closes the session, with its pin and label', () => {
    const id = open({ name: 'api', worktree: 'feat/x', taskKey: 'SHOP-1' })
    parks.setPark(id, { pinned: true, label: 'docs' })
    const list = svc.archiveAdd(id)
    expect(log).toEqual(['write session-archive', 'kill t1'])
    expect(list).toMatchObject([
      {
        id: 't1',
        kind: 'claude',
        cwd: '/work/shop',
        agentSession: 'abc-123',
        name: 'api',
        worktree: 'feat/x',
        taskKey: 'SHOP-1',
        park: { pinned: true, label: 'docs' }
      }
    ])
  })

  it('keeps an agent typed into a plain terminal as that agent', () => {
    expect(svc.archiveAdd(open({ kind: 'shell', agent: 'codex' }))[0].kind).toBe('codex')
  })

  it.each<[string, Partial<TerminalInfo>]>([
    ['has no known agent session', { agentSession: undefined }],
    ['runs on another machine', { machine: 'm1' }],
    ['is a plain terminal', { kind: 'shell', agent: undefined }],
    ['has an agent without a resume command', { kind: 'goose' as never, agent: 'goose' as never }],
    ['belongs to a removed custom agent', { kind: 'custom:gone', agent: undefined }]
  ])('refuses a session that %s and leaves it running', (_name, patch) => {
    const id = open(patch)
    expect(() => svc.archiveAdd(id)).toThrow('nie można zarchiwizować')
    expect(live.has(id)).toBe(true)
    expect(files.has('session-archive')).toBe(false)
  })

  it('does not list a session that is open again under the same id', () => {
    const id = open()
    svc.archiveAdd(id)
    expect(svc.archiveList()).toHaveLength(1)
    open()
    expect(svc.archiveList()).toEqual([])
  })
})

describe('restoring a terminal session', () => {
  it('resumes the agent session in its folder under the same id and puts the pin back', async () => {
    const id = open({ kind: 'custom:mine', agent: undefined, name: 'api' })
    parks.setPark(id, { pinned: true, group: 'release' })
    svc.archiveAdd(id)
    parks.forgetPark(id)
    await svc.archiveRestore(id)
    expect(started[0].opts).toMatchObject({
      id: 't1',
      kind: 'custom:mine',
      cwd: '/work/shop',
      resume: 'abc-123',
      name: 'api'
    })
    expect(started[0].extra.hint).toContain('Mine')
    expect(parks.listParks()).toEqual({ t1: { pinned: true, group: 'release' } })
    expect(files.get('session-archive')).toEqual([])
  })

  it('gives up a name another session took in the meantime', async () => {
    svc.archiveAdd(open({ name: 'api' }))
    open({ id: 't2', name: 'api' })
    await svc.archiveRestore('t1')
    expect(started[0].opts.name).toBeUndefined()
  })

  it('stays in the archive when the agent cannot start', async () => {
    svc.archiveAdd(open())
    fail = 'no shell'
    await expect(svc.archiveRestore('t1')).rejects.toThrow('no shell')
    expect(svc.archiveList()).toHaveLength(1)
    fail = undefined
    await expect(svc.archiveRestore('t1')).resolves.toMatchObject({ id: 't1' })
  })

  it('starts one session when restore is pressed twice, and says when the session is gone', async () => {
    svc.archiveAdd(open())
    await Promise.all([svc.archiveRestore('t1'), svc.archiveRestore('t1')])
    expect(started).toHaveLength(1)
    await expect(svc.archiveRestore('t1')).rejects.toThrow('nie ma już w archiwum')
  })
})

describe('removing and searching', () => {
  it('removes one record and keeps the others', () => {
    svc.archiveAdd(open())
    svc.archiveAdd(open({ id: 't2', agentSession: 'def-456' }))
    expect(svc.archiveRemove('t1').map((r) => r.id)).toEqual(['t2'])
  })

  it('leaves the agent sessions of archived terminals and chats out of the history', () => {
    svc.archiveAdd(open())
    files.set('chats', [
      { id: 'c1', sessionId: 'chat-1', archived: { at: 5 } },
      { id: 'c2', sessionId: 'chat-2' },
      { id: 'c3', sessionId: 'chat-3', archived: 'broken' },
      null
    ])
    const sessions = ['abc-123', 'chat-1', 'chat-2', 'chat-3', 'other'].map((id) => ({ id }))
    expect(svc.withoutArchived(sessions).map((s) => s.id)).toEqual(['chat-2', 'chat-3', 'other'])
    svc.archiveRemove('t1')
    expect(svc.withoutArchived(sessions).map((s) => s.id)).toContain('abc-123')
  })
})
