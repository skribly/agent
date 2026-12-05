/*
 * Tests the review notes store of the code view with a fake bridge: a note is shown only after the main process
 * stored it, the list stays in review order, removing takes the notes out of both, and a slow answer for a project
 * the person has already left is ignored.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { must } from '../helpers/must'
import type { DiffNote } from '../../src/shared/diff-notes'

const stored = new Map<string, DiffNote[]>()
let release: (() => void) | undefined
const api = {
  diffNotesList: vi.fn<(p: string) => Promise<DiffNote[]>>(async (p) => {
    if (p === 'slow') await new Promise<void>((r) => (release = r))
    return stored.get(p) || []
  }),
  diffNoteSave: vi.fn<(p: string, n: Partial<DiffNote>) => Promise<DiffNote>>(async (p, n) => {
    const saved = { id: n.id || `n${stored.size}${Math.random()}`, createdAt: 't', ...n } as DiffNote
    stored.set(p, [...(stored.get(p) || []).filter((x) => x.id !== saved.id), saved])
    return saved
  }),
  diffNotesRemove: vi.fn<(p: string, ids: string[]) => Promise<void>>(
    async (p, ids) =>
      void stored.set(
        p,
        (stored.get(p) || []).filter((x) => !ids.includes(x.id))
      )
  )
}
vi.mock('../../src/renderer/src/lib/api', () => ({ api, on: () => () => undefined }))

const { useNotes } = await import('../../src/renderer/src/components/code/notes')
const input = (file: string, start: number, text = 'x') => ({
  file,
  side: 'new' as const,
  start,
  end: start,
  quote: '',
  text
})

beforeEach(() => {
  stored.clear()
  useNotes.setState({ projectId: undefined, notes: [] })
})

describe('review notes store', () => {
  it('loads, saves in review order, edits in place and removes', async () => {
    await useNotes.getState().load('p')
    await useNotes.getState().save(input('b.ts', 1))
    const a9 = await useNotes.getState().save(input('a.ts', 9))
    await useNotes.getState().save(input('a.ts', 2))
    expect(useNotes.getState().notes.map((n) => `${n.file}:${n.start}`)).toEqual(['a.ts:2', 'a.ts:9', 'b.ts:1'])
    await useNotes.getState().save({ ...input('a.ts', 9, 'edited'), id: must(a9).id })
    expect(useNotes.getState().notes).toHaveLength(3)
    expect(useNotes.getState().notes.find((n) => n.id === must(a9).id)?.text).toBe('edited')
    await useNotes.getState().remove([must(a9).id])
    expect(useNotes.getState().notes).toHaveLength(2)
    expect(stored.get('p')).toHaveLength(2)
  })

  it('does nothing before a project is loaded', async () => {
    expect(await useNotes.getState().save(input('a.ts', 1))).toBeUndefined()
    await useNotes.getState().remove(['x'])
    expect(api.diffNotesRemove).not.toHaveBeenCalled()
  })

  it('ignores the answer for a project that is no longer open', async () => {
    stored.set('slow', [
      { id: 's', file: 'old.ts', side: 'new', start: 1, end: 1, quote: '', text: 'x', createdAt: 't' }
    ])
    const pending = useNotes.getState().load('slow')
    await useNotes.getState().load('p')
    release?.()
    await pending
    expect(useNotes.getState().projectId).toBe('p')
    expect(useNotes.getState().notes).toEqual([])
  })
})
