/*
 * Tests the note on a session: it is kept in the session's park record beside the label, a key in it is masked before it
 * is stored, a damaged note is dropped, an undo gives the earlier note back, and the archive shows it and finds a
 * session by it.
 */
import { describe, expect, it } from 'vitest'
import { archiveRows, undoPark } from '../src/shared/session-archive'
import { patchPark, sanitizeParks, SESSION_NOTE_MAX, sessionNote } from '../src/shared/session-park'

const key = ['ghp', 'a1B2'.repeat(9)].join('_')

describe('the note on a session', () => {
  it('sets, keeps and removes a note on the park record', () => {
    const set = patchPark({}, 'a', { note: '  Chose SQLite:\nno server to run ' })
    expect(set.a).toEqual({ note: 'Chose SQLite:\nno server to run' })
    expect(patchPark(set, 'a', { pinned: true }).a).toEqual({ pinned: true, note: 'Chose SQLite:\nno server to run' })
    expect(patchPark(set, 'a', { note: null })).toEqual({})
    expect(patchPark(set, 'a', { note: '  ' })).toEqual({})
  })

  it('reads a stored note, drops a damaged one and limits its length', () => {
    expect(sanitizeParks({ a: { note: 'why' }, b: { note: 7 } })).toEqual({ a: { note: 'why' } })
    expect(sessionNote('x'.repeat(SESSION_NOTE_MAX + 50))).toHaveLength(SESSION_NOTE_MAX)
  })

  it('masks a key and stays the same when it is read again', () => {
    const note = sessionNote(`Rotated ${key} today`)
    expect(note).not.toContain(key)
    expect(note).toContain('Rotated ghp_')
    expect(sessionNote(note)).toBe(note)
  })

  it('gives the earlier note back on undo', () => {
    expect(undoPark({ note: 'old' }, { note: null })).toEqual({ note: 'old' })
    expect(undoPark(undefined, { note: 'new' })).toEqual({ note: null })
  })

  it('shows in the archive and is searched there', () => {
    const chat = { id: 'c', title: 'Login', agent: 'claude' as const, cwd: '/work' }
    const chats = [
      { ...chat, archived: { at: 2, park: { note: 'Waits for the client' } } },
      { ...chat, id: 'd', archived: { at: 1 } }
    ]
    const rows = archiveRows(chats, [], 'CLIENT', () => undefined)
    expect(rows.map((r) => [r.id, r.note])).toEqual([['c', 'Waits for the client']])
    expect(archiveRows(chats, [], '', () => undefined)).toHaveLength(2)
  })
})
