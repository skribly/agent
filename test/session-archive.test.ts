/*
 * Tests the pure rules of the session archive and of taking a session action back: a damaged or newer file never breaks
 * the list, the rows are sorted and searched, and an undo gives back exactly what the session had before.
 */
import { describe, expect, it } from 'vitest'
import {
  archiveRows,
  parseArchivedTerminals,
  parseArchiveMark,
  sessionAction,
  undoPark,
  type ArchivedTerminal
} from '../src/shared/session-archive'
import { patchPark, type SessionPark, type SessionParkPatch, type SessionParks } from '../src/shared/session-park'

const terminal = (patch: Partial<ArchivedTerminal> = {}): ArchivedTerminal => ({
  id: 't1',
  kind: 'claude',
  cwd: '/work/shop',
  title: 'Claude Code',
  agentSession: 'abc-123',
  at: 1000,
  ...patch
})

describe('the mark of an archived chat', () => {
  it('keeps the time and the park record, without the parts it does not know', () => {
    expect(parseArchiveMark({ at: 5, park: { pinned: true, label: ' docs ', color: 'red' }, by: 'x' })).toEqual({
      at: 5,
      park: { pinned: true, label: 'docs' }
    })
    expect(parseArchiveMark({ at: 5, park: 'broken' })).toEqual({ at: 5 })
  })

  it('drops a mark without a real time, so the chat is simply not archived', () => {
    for (const bad of [
      undefined,
      null,
      true,
      'yes',
      [],
      {},
      { at: 'today' },
      { at: 0 },
      { at: Number.NaN },
      { at: 1e300 }
    ])
      expect(parseArchiveMark(bad)).toBeUndefined()
  })
})

describe('the file of archived terminals', () => {
  it('reads whole records and ignores fields of a newer version', () => {
    const full = terminal({ projectId: 'p1', taskKey: 'SHOP-1', name: 'api', worktree: 'feat/x', agent: 'claude' })
    expect(parseArchivedTerminals([{ ...full, later: { any: 1 } }])).toEqual([full])
  })

  it('drops records that could not be resumed, damaged ones and a second record of the same session', () => {
    const records = [
      terminal(),
      terminal({ title: 'again' }),
      terminal({ id: 't2', agentSession: '' }),
      terminal({ id: 't3', kind: 'shell' }),
      { ...terminal({ id: 't4' }), at: undefined },
      { ...terminal({ id: 't5' }), cwd: 7 },
      null,
      'text'
    ]
    expect(parseArchivedTerminals(records).map((r) => r.title)).toEqual(['Claude Code'])
    expect(parseArchivedTerminals({ t1: terminal() })).toEqual([])
  })
})

const chats = [
  {
    id: 'c1',
    title: 'Stop times',
    agent: 'codex' as const,
    cwd: '/work/bus',
    projectId: 'p2',
    archived: { at: 3000 }
  },
  { id: 'c2', title: 'Still open', agent: 'claude' as const, cwd: '/work/bus', projectId: 'p2' }
]
const names = (id: string | undefined) => ({ p1: 'Shop', p2: 'Bus' })[id ?? '']
const found = (query: string) => archiveRows(chats, [terminal({ projectId: 'p1' })], query, names).map((r) => r.id)

describe('the rows of the archive', () => {
  it('lists archived sessions only, the newest first', () => {
    const rows = archiveRows(chats, [terminal(), terminal({ id: 't2', name: 'api', at: 9000 })], '', names)
    expect(rows.map((r) => [r.type, r.title])).toEqual([
      ['terminal', '@api'],
      ['chat', 'Stop times'],
      ['terminal', 'Claude Code']
    ])
  })

  it('finds every word in the title, the agent, the folder or the project, in any order and case', () => {
    expect(found('  BUS stop ')).toEqual(['c1'])
    expect(found('codex')).toEqual(['c1'])
    expect(found('work/shop')).toEqual(['t1'])
    expect(found('Shop claude')).toEqual(['t1'])
    expect(found('bus claude')).toEqual([])
  })
})

describe('taking a session action back', () => {
  it('offers an undo for an unpin, a settle and a snooze, and for nothing else', () => {
    expect(sessionAction({ pinned: false })).toBe('unpinned')
    expect(sessionAction({ settledAt: 5 })).toBe('settled')
    expect(sessionAction({ snoozeUntil: 'forever' })).toBe('snoozed')
    for (const patch of [{ pinned: true }, { settledAt: null }, { snoozeUntil: null }, { label: 'x' }, {}])
      expect(sessionAction(patch)).toBeUndefined()
  })

  it.each<[string, SessionPark | undefined, SessionParkPatch]>([
    ['an unpin', { pinned: true, label: 'docs' }, { pinned: false }],
    ['the first snooze', undefined, { snoozeUntil: 'forever' }],
    ['a longer snooze over a shorter one', { snoozeUntil: 5000 }, { snoozeUntil: 'forever' }],
    ['a place in the list', { order: 2, label: 'docs' }, { order: null }],
    ['a settle of a pinned session', { pinned: true, group: 'release' }, { settledAt: 7000 }]
  ])('restores the record as it was before %s', (_name, before, patch) => {
    const parks: SessionParks = before ? { s: before } : {}
    const after = patchPark(parks, 's', patch)
    expect(after).not.toEqual(parks)
    expect(patchPark(after, 's', undoPark(before, patch))).toEqual(parks)
  })

  it('leaves alone what changed in the meantime in the other fields', () => {
    const after = patchPark({ s: { pinned: true } }, 's', { pinned: false })
    const labelled = patchPark(after, 's', { label: 'later' })
    expect(patchPark(labelled, 's', undoPark({ pinned: true }, { pinned: false }))).toEqual({
      s: { pinned: true, label: 'later' }
    })
  })
})
