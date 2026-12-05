/*
 * Tests for the notes on a diff: the checks on a stored note, the order of the review, the message that is built for
 * the agent (a file name with spaces, backticks or a newline, a deleted file, a binary file, quoted lines that hold
 * code fences) and the store that keeps the notes per project, on memory.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  buildReviewMessage,
  codeBlock,
  codeSpan,
  NOTE_LIMITS,
  sanitizeNote,
  sortNotes,
  type DiffNote
} from '../src/shared/diff-notes'
import { createDiffNoteStore } from '../src/main/services/diff-notes'

vi.mock('electron', () => import('./helpers/electron'))

let n = 0
const id = () => `id${++n}`
const now = () => '2026-11-11T10:00:00.000Z'
const note = (over: Partial<DiffNote> = {}): DiffNote => ({
  id: id(),
  file: 'src/a.ts',
  side: 'new',
  start: 3,
  end: 3,
  quote: 'const a = 1',
  text: 'Rename it.',
  createdAt: now(),
  ...over
})

const memory = () => {
  let data: Record<string, unknown> = {}
  return {
    storage: {
      load: () => data,
      save: (all: Record<string, DiffNote[]>) => void (data = JSON.parse(JSON.stringify(all)))
    },
    raw: () => data,
    plant: (value: Record<string, unknown>) => void (data = value)
  }
}

describe('sanitizeNote', () => {
  it('keeps a good note and trims the text', () => {
    const s = sanitizeNote({ file: 'a.ts', start: 2, end: 4, quote: 'x\r\ny', text: '  hi  ' }, id, now)
    expect(s).toMatchObject({ file: 'a.ts', side: 'new', start: 2, end: 4, quote: 'x\ny', text: 'hi' })
  })
  it('refuses a note without file, text or a sane range', () => {
    for (const bad of [
      null,
      'x',
      { file: '', start: 1, end: 1, text: 'a' },
      { file: 'a', start: 1, end: 1, text: '  ' },
      { file: 'a', start: 0, end: 1, text: 'a' },
      { file: 'a', start: 3, end: 2, text: 'a' },
      { file: 'a', start: 1.5, end: 2, text: 'a' }
    ])
      expect(sanitizeNote(bad, id, now)).toBeUndefined()
  })
  it('takes no lines for a binary file and puts a deleted file on the old side', () => {
    expect(
      sanitizeNote({ file: 'a.png', binary: true, start: 4, end: 9, quote: 'junk', text: 'Too big.' }, id, now)
    ).toMatchObject({
      binary: true,
      start: 0,
      end: 0,
      quote: ''
    })
    expect(
      sanitizeNote({ file: 'a', deleted: true, side: 'new', start: 1, end: 1, text: 'Why?' }, id, now)
    ).toMatchObject({
      side: 'old',
      deleted: true
    })
  })
  it('bounds the text and the quote', () => {
    const s = sanitizeNote({ file: 'a', start: 1, end: 1, text: 'x'.repeat(9999), quote: 'y'.repeat(9999) }, id, now)
    expect(s?.text).toHaveLength(NOTE_LIMITS.text)
    expect(s?.quote).toHaveLength(NOTE_LIMITS.quote)
  })
  it('replaces an id that is not plain', () => {
    expect(sanitizeNote({ id: '../x', file: 'a', start: 1, end: 1, text: 'a' }, () => 'fresh', now)?.id).toBe('fresh')
  })
})

describe('sortNotes', () => {
  it('orders by file, then line, then time', () => {
    const a = note({ file: 'b.ts', start: 1, end: 1 })
    const b = note({ file: 'a.ts', start: 9, end: 9 })
    const c = note({ file: 'a.ts', start: 2, end: 8 })
    const d = note({ file: 'a.ts', start: 2, end: 3 })
    expect(sortNotes([a, b, c, d]).map((x) => x.id)).toEqual([d.id, c.id, b.id, a.id])
  })
})

describe('buildReviewMessage', () => {
  it('is empty without notes', () => expect(buildReviewMessage([])).toBe(''))

  it('numbers the notes in review order with file, lines, quote and text', () => {
    const msg = buildReviewMessage([
      note({ file: 'src/b.ts', start: 7, end: 9, quote: 'l7\nl8\nl9', text: 'Second file.' }),
      note({ file: 'src/a.ts', start: 3, end: 3, quote: 'const a = 1', text: 'First file.' })
    ])
    expect(msg).toContain('2 notes in 2 files')
    expect(msg.indexOf('Note 1 of 2: `src/a.ts` line 3')).toBeGreaterThan(-1)
    expect(msg.indexOf('Note 2 of 2: `src/b.ts` lines 7-9')).toBeGreaterThan(msg.indexOf('Note 1 of 2'))
    expect(msg).toContain('```\nl7\nl8\nl9\n```')
    expect(msg).toContain('Note: First file.')
  })

  it('writes a file name with spaces, backticks and a newline so it cannot break the layout', () => {
    expect(codeSpan('my docs/read me.md')).toBe('`my docs/read me.md`')
    expect(codeSpan('a`b')).toBe('``a`b``')
    expect(codeSpan('`edge`')).toBe('`` `edge` ``')
    const msg = buildReviewMessage([note({ file: 'odd\nname`x.ts', quote: '', text: 'ok' })])
    expect(msg).toContain('``odd\\u000aname`x.ts``')
    expect(msg.split('\n').filter((l) => l.startsWith('### '))).toHaveLength(1)
  })

  it('keeps quoted code that holds a fence inside a longer fence', () => {
    expect(codeBlock('a\n```js\nb\n```')).toBe('````\na\n```js\nb\n```\n````')
    const msg = buildReviewMessage([note({ quote: 'x\n```\ny' })])
    expect(msg).toContain('````\nx\n```\ny\n````')
  })

  it('marks a deleted file and a note on the old version', () => {
    const msg = buildReviewMessage([
      note({ file: 'gone.ts', deleted: true, side: 'old', text: 'Keep it.' }),
      note({ file: 'kept.ts', side: 'old', text: 'Why removed?' })
    ])
    expect(msg).toContain('(deleted file, lines of the old version)')
    expect(msg).toContain('(lines of the old version, before your change)')
  })

  it('gives a binary file one note with no lines and no quote', () => {
    const msg = buildReviewMessage([
      note({ file: 'logo.png', binary: true, start: 0, end: 0, quote: '', text: 'Compress.' })
    ])
    expect(msg).toContain('Note 1 of 1: `logo.png` (binary file, no lines)')
    expect(msg).not.toContain('```')
    expect(msg).toContain('Note: Compress.')
  })

  it('indents a note of several lines so it stays one note', () => {
    const msg = buildReviewMessage([note({ text: 'one\ntwo' })])
    expect(msg).toContain('Note: one\n      two')
  })
})

describe('the note store', () => {
  it('adds, edits in place and removes notes of one project only', () => {
    const m = memory()
    const store = createDiffNoteStore(m.storage, id, now)
    const first = store.save('p1', { file: 'a.ts', start: 1, end: 1, text: 'one' })
    store.save('p2', { file: 'z.ts', start: 1, end: 1, text: 'other project' })
    const edited = store.save('p1', { id: first.id, file: 'a.ts', start: 1, end: 2, text: 'changed' })
    expect(edited.createdAt).toBe(first.createdAt)
    expect(store.list('p1')).toHaveLength(1)
    expect(store.list('p1')[0]).toMatchObject({ text: 'changed', end: 2 })
    store.remove('p1', [first.id])
    expect(store.list('p1')).toEqual([])
    expect(store.list('p2')).toHaveLength(1)
    expect(Object.keys(m.raw())).toEqual(['p2'])
  })

  it('survives a restart: a new store over the same file reads the notes', () => {
    const m = memory()
    createDiffNoteStore(m.storage, id, now).save('p', { file: 'a b.ts', start: 4, end: 5, quote: 'q', text: 'kept' })
    expect(createDiffNoteStore(m.storage, id, now).list('p')).toMatchObject([{ file: 'a b.ts', text: 'kept' }])
  })

  it('drops damaged entries when it reads and refuses a bad note when it saves', () => {
    const m = memory()
    m.plant({ p: [{ file: 'a', start: 1, end: 1, text: 'fine' }, { nope: true }, 7], q: 'x' })
    const store = createDiffNoteStore(m.storage, id, now)
    expect(store.list('p')).toHaveLength(1)
    expect(store.list('q')).toEqual([])
    expect(() => store.save('p', { file: 'a', start: 5, end: 1, text: 'bad' })).toThrow('Notatka musi mieć plik')
  })

  it('stops at the limit', () => {
    const store = createDiffNoteStore(memory().storage, id, now)
    for (let i = 0; i < NOTE_LIMITS.notes; i++) store.save('p', { file: 'a', start: i + 1, end: i + 1, text: 't' })
    expect(() => store.save('p', { file: 'a', start: 999, end: 999, text: 't' })).toThrow('Najwyżej 200 notatek')
  })
})
