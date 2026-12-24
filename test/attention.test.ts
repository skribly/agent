/*
 * Tests of the attention inbox: how status changes become marks, the order of the list (newest first), the seen state,
 * the count that the badges show, the choice of the line of meaning, and the main process service that stores the
 * marks so they survive a restart and announces every change once.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { must } from './helpers/must'
import {
  meaningLine,
  needsPerson,
  nextMark,
  orderEntries,
  sanitizeMarks,
  seenMark,
  snapshotOf,
  unseenMark,
  type AttentionMark,
  type AttentionMarks
} from '../src/shared/attention'

const at = (
  now: number,
  status: Parameters<typeof nextMark>[1]['status'],
  extra: { exitCode?: number; line?: string; booting?: boolean } = {}
) => ({ status, now, line: extra.line ?? '', exitCode: extra.exitCode, booting: extra.booting })
const mark = (reason: AttentionMark['reason'], since: number, seen = false, line = ''): AttentionMark => ({
  reason,
  since,
  seen,
  line
})

describe('unseenMark', () => {
  it('keeps the reason, the time and the line of a seen mark', () => {
    const seen = { reason: 'blocked', since: 5, line: 'Proceed?', seen: true } as const
    expect(unseenMark(seen, 90, 'x')).toEqual({ ...seen, seen: false })
    const unseen = { ...seen, seen: false }
    expect(unseenMark(unseen, 90, 'x')).toBe(unseen)
  })

  it('makes a result out of a session without a mark', () => {
    expect(unseenMark(undefined, 90, 'y'.repeat(500))).toEqual({
      reason: 'done',
      since: 90,
      line: 'y'.repeat(160),
      seen: false
    })
  })
})

describe('nextMark', () => {
  it('opens a mark when a session blocks, fails or finishes', () => {
    expect(nextMark(undefined, at(10, 'blocked', { line: 'Run npm test?' }))).toEqual({
      reason: 'blocked',
      since: 10,
      line: 'Run npm test?',
      seen: false
    })
    expect(nextMark(undefined, at(20, 'done', { line: 'All tests pass' }))).toMatchObject({
      reason: 'done',
      since: 20,
      seen: false
    })
    expect(nextMark(undefined, at(30, 'exited', { exitCode: 1, line: 'Error: 429' }))).toMatchObject({
      reason: 'failed',
      since: 30,
      seen: false
    })
  })

  it('does not treat a clean exit as something to look at', () => {
    expect(nextMark(undefined, at(30, 'exited', { exitCode: 0 }))).toBeUndefined()
    expect(nextMark(undefined, at(30, 'exited'))).toBeUndefined()
    const prev = mark('done', 5)
    expect(nextMark(prev, at(30, 'exited', { exitCode: 0 }))).toBe(prev)
  })

  it('clears the mark when the agent works again', () => {
    expect(nextMark(mark('blocked', 1), at(5, 'working'))).toBeUndefined()
    expect(nextMark(mark('done', 1), at(5, 'working'))).toBeUndefined()
    expect(nextMark(mark('done', 1), at(5, 'starting'))).toBeUndefined()
  })

  it('keeps the mark while a restored session boots, and when it only becomes idle', () => {
    const prev = mark('done', 1)
    expect(nextMark(prev, at(5, 'working', { booting: true }))).toBe(prev)
    expect(nextMark(prev, at(6, 'idle'))).toBe(prev)
  })

  it('keeps the original moment of a mark that was not seen and has the same reason', () => {
    expect(nextMark(mark('blocked', 10, false, 'old'), at(50, 'blocked', { line: 'new' }))).toEqual({
      reason: 'blocked',
      since: 10,
      line: 'new',
      seen: false
    })
  })

  it('starts a new mark when the earlier one was seen or had another reason', () => {
    expect(nextMark(mark('done', 10, true), at(50, 'done'))).toMatchObject({ since: 50, seen: false })
    expect(nextMark(mark('done', 10), at(50, 'blocked'))).toMatchObject({ reason: 'blocked', since: 50 })
  })
})

describe('the list', () => {
  const marks: AttentionMarks = {
    a: mark('done', 100),
    b: mark('blocked', 300, true),
    c: mark('failed', 200),
    d: mark('done', 400, true),
    e: mark('blocked', 300)
  }

  it('lists blocked sessions always and the others until they are seen', () => {
    expect(snapshotOf(marks).entries.map((e) => e.id)).toEqual(['b', 'e', 'c', 'a'])
    expect(needsPerson(marks.b)).toBe(true)
    expect(needsPerson(marks.d)).toBe(false)
  })

  it('puts the newest first and breaks a tie by id', () => {
    const ordered = orderEntries(Object.entries(marks).map(([id, m]) => Object.assign({ id }, m)))
    expect(ordered.map((e) => e.id)).toEqual(['d', 'b', 'e', 'c', 'a'])
  })

  it('counts what waits for the person and has not been seen', () => {
    expect(snapshotOf(marks).count).toBe(3)
    expect(snapshotOf({}).count).toBe(0)
  })

  it('drops a seen result from the list and the count, and keeps a seen question listed but not counted', () => {
    const next: AttentionMarks = { ...marks, a: must(seenMark(marks.a)), b: must(seenMark(marks.b)) }
    const snap = snapshotOf(next)
    expect(snap.entries.map((e) => e.id)).toEqual(['b', 'e', 'c'])
    expect(snap.count).toBe(2)
  })

  it('seeing a session twice or a session without a mark changes nothing', () => {
    const seen = mark('done', 1, true)
    expect(seenMark(seen)).toBe(seen)
    expect(seenMark(undefined)).toBeUndefined()
  })
})

describe('sanitizeMarks', () => {
  it('keeps well formed marks and drops the rest', () => {
    const out = sanitizeMarks({
      ok: { reason: 'done', since: 5, line: 'x', seen: false },
      bad1: { reason: 'nope', since: 5, seen: false },
      bad2: { reason: 'done', since: 'now', seen: false },
      bad3: null,
      bad4: { reason: 'done', since: 1 }
    })
    expect(Object.keys(out)).toEqual(['ok'])
    expect(sanitizeMarks(null)).toEqual({})
    expect(sanitizeMarks([1, 2])).toEqual({})
  })
})

describe('meaningLine', () => {
  it('takes the last line of text and skips frames and hints', () => {
    const screen = [
      '',
      'Zrobione: ulubione zapisuje kody przystanków.',
      '',
      '╭────────────────╮',
      '│ > │',
      '╰────────────────╯',
      '  ? for shortcuts',
      ''
    ]
    expect(meaningLine(screen)).toBe('Zrobione: ulubione zapisuje kody przystanków.')
  })

  it('prefers the question for a blocked session', () => {
    const screen = [
      'Edit src/list.ts',
      ' Do you want to make this edit?',
      ' 1. Yes',
      ' 2. No, tell the agent what to do',
      '',
      ' Esc to cancel'
    ]
    expect(meaningLine(screen, 'blocked')).toBe('Do you want to make this edit?')
    expect(meaningLine(screen, 'done')).toBe('Esc to cancel')
  })

  it('drops the bullet an agent puts before a message', () => {
    expect(meaningLine(['\u25cf Gotowe: ulubione zapisuje kody.'])).toBe('Gotowe: ulubione zapisuje kody.')
  })

  it('strips box drawing and cuts a long line', () => {
    expect(meaningLine(['│ Wynik: 12 testów przechodzi │'])).toBe('Wynik: 12 testów przechodzi')
    expect(meaningLine(['x'.repeat(400)]).length).toBe(160)
    expect(meaningLine(['', '   ', '───'])).toBe('')
  })
})

describe('the service', () => {
  const files = new Map<string, unknown>()
  const emitted: Array<{ name: string; count: number }> = []

  const load = async () => {
    vi.resetModules()
    vi.doMock('../src/main/store', () => ({
      readJson: (name: string, fallback: unknown) => files.get(name) ?? fallback,
      writeJson: (name: string, value: unknown) => (files.set(name, JSON.parse(JSON.stringify(value))), value)
    }))
    vi.doMock('../src/main/bus', () => ({
      emit: (name: string, payload: { count: number }) => emitted.push({ name, count: payload.count })
    }))
    return import('../src/main/services/attention')
  }

  beforeEach(() => {
    files.clear()
    emitted.length = 0
  })

  it('announces a change once and nothing when nothing changed', async () => {
    const svc = await load()
    svc.recordAttention('t1', at(10, 'blocked', { line: 'Proceed?' }))
    svc.recordAttention('t1', at(11, 'blocked', { line: 'Proceed?' }))
    expect(emitted).toEqual([{ name: 'attention:update', count: 1 }])
    svc.recordAttention('t1', at(12, 'working'))
    expect(emitted.map((e) => e.count)).toEqual([1, 0])
  })

  it('keeps the seen and unseen state over a restart', async () => {
    let svc = await load()
    svc.recordAttention('t1', at(10, 'done', { line: 'Finished' }))
    svc.recordAttention('t2', at(20, 'exited', { exitCode: 2, line: 'Crashed' }))
    svc.recordAttention('t3', at(30, 'done', { line: 'Also finished' }))
    svc.seenAttention('t3')
    svc.freezeAttention()
    svc.flushAttention()

    svc = await load()
    expect(svc.attentionSnapshot().entries.map((e) => [e.id, e.reason, e.seen])).toEqual([
      ['t2', 'failed', false],
      ['t1', 'done', false]
    ])
    svc.seenAttention('t2')
    expect(svc.attentionSnapshot().count).toBe(1)
  })

  it('puts a seen session back and announces it once', async () => {
    const svc = await load()
    svc.recordAttention('t1', at(10, 'done', { line: 'Finished' }))
    svc.seenAttention('t1')
    expect(svc.attentionSnapshot().entries).toEqual([])
    emitted.length = 0
    svc.unseenAttention('t1', 'other line')
    svc.unseenAttention('t1', 'other line')
    expect(emitted.map((e) => e.count)).toEqual([1])
    expect(svc.attentionSnapshot().entries[0]).toMatchObject({ id: 't1', reason: 'done', since: 10, line: 'Finished' })
    svc.recordAttention('t1', at(20, 'idle'))
    expect(svc.attentionSnapshot().count).toBe(1)
    svc.recordAttention('t1', at(30, 'working'))
    expect(svc.attentionSnapshot().count).toBe(0)
  })

  it('does not lose the marks when the panes are closed while the app quits', async () => {
    let svc = await load()
    svc.recordAttention('t1', at(10, 'blocked', { line: 'Proceed?' }))
    svc.freezeAttention()
    svc.forgetAttention('t1')
    svc.recordAttention('t1', at(11, 'working'))
    svc = await load()
    expect(svc.attentionSnapshot().count).toBe(1)
  })

  it('forgets a closed session and prunes sessions that are gone', async () => {
    const svc = await load()
    svc.recordAttention('t1', at(10, 'done'))
    svc.recordAttention('t2', at(11, 'done'))
    svc.recordAttention('t3', at(12, 'done'))
    svc.forgetAttention('t1')
    svc.pruneAttention(['t3'])
    expect(svc.attentionSnapshot().entries.map((e) => e.id)).toEqual(['t3'])
  })

  it('tells the listeners the stored count at start', async () => {
    files.set('attention', {
      t1: { reason: 'blocked', since: 1, line: '', seen: false },
      t2: { reason: 'blocked', since: 2, line: '', seen: true }
    })
    const svc = await load()
    const counts: number[] = []
    svc.onAttention((s) => counts.push(s.count))
    svc.announceAttention()
    expect(counts).toEqual([1])
  })
})
