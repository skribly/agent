/*
 * Manages real thread archival state (hiding archived sessions from active views
 * and rejecting new messages until unarchived) and rationale notes on sessions.
 */

export interface ArchivableThread {
  id: string
  archivedAt?: number
  note?: string
  noteUpdatedAt?: number
}

export interface ThreadSendGuardResult {
  allowed: boolean
  reason?: 'archived'
}

export function archiveThread<T extends ArchivableThread>(thread: T, now = Date.now()): T {
  return {
    ...thread,
    archivedAt: thread.archivedAt ?? now
  }
}

export function unarchiveThread<T extends ArchivableThread>(thread: T): T {
  const next = { ...thread }
  delete next.archivedAt
  return next
}

export function canAcceptThreadMessage(thread: ArchivableThread): ThreadSendGuardResult {
  if (thread.archivedAt !== undefined) {
    return { allowed: false, reason: 'archived' }
  }
  return { allowed: true }
}

export function partitionArchivedThreads<T extends ArchivableThread>(
  threads: readonly T[]
): { active: T[]; archived: T[] } {
  const active: T[] = []
  const archived: T[] = []
  for (const thread of threads) {
    if (thread.archivedAt !== undefined) archived.push(thread)
    else active.push(thread)
  }
  return { active, archived }
}

export function setThreadNote<T extends ArchivableThread>(thread: T, rawNote: string, now = Date.now()): T {
  const clean = rawNote.trim().slice(0, 500)
  const next = { ...thread }
  if (!clean) {
    delete next.note
    delete next.noteUpdatedAt
    return next
  }
  next.note = clean
  next.noteUpdatedAt = now
  return next
}
