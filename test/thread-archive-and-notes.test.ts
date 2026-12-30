/*
 * Verifies real thread archive state, send-message blocking while archived,
 * active/archived partitioning, and session rationale notes.
 */

import { describe, expect, it } from 'vitest'
import {
  archiveThread,
  canAcceptThreadMessage,
  partitionArchivedThreads,
  setThreadNote,
  unarchiveThread,
  type ArchivableThread
} from '../src/shared/thread-archive-and-notes'

describe('thread-archive-and-notes', () => {
  it('archives and unarchives a thread while blocking messages until unarchived', () => {
    const base: ArchivableThread & { title: string } = { id: 's1', title: 'Refactor auth' }
    expect(canAcceptThreadMessage(base)).toEqual({ allowed: true })

    const archived = archiveThread(base, 5_000)
    expect(archived.archivedAt).toBe(5_000)
    expect(canAcceptThreadMessage(archived)).toEqual({ allowed: false, reason: 'archived' })

    const restored = unarchiveThread(archived)
    expect(restored.archivedAt).toBeUndefined()
    expect(canAcceptThreadMessage(restored)).toEqual({ allowed: true })
  })

  it('partitions active and archived threads and stores trimmed rationale notes', () => {
    const s1 = setThreadNote<ArchivableThread>({ id: 's1' }, '  Kept legacy token format for mobile clients  ', 9_000)
    const s2 = archiveThread<ArchivableThread>({ id: 's2' }, 8_000)

    expect(s1.note).toBe('Kept legacy token format for mobile clients')
    expect(s1.noteUpdatedAt).toBe(9_000)
    expect(setThreadNote(s1, '   ', 10_000).note).toBeUndefined()

    const { active, archived } = partitionArchivedThreads([s1, s2])
    expect(active.map((s) => s.id)).toEqual(['s1'])
    expect(archived.map((s) => s.id)).toEqual(['s2'])
  })
})
