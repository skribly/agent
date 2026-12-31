/*
 * Identifies unfinished agent sessions that have been idle for several days
 * without being snoozed or archived so the app can surface gentle reminders.
 */

export interface ReminderCandidateSession {
  id: string
  title: string
  status: 'running' | 'waiting' | 'paused' | 'finished' | 'failed' | 'cancelled'
  updatedAt: number
  snoozedUntil?: number
  archivedAt?: number
}

export interface StaleSessionReminder {
  sessionId: string
  title: string
  status: ReminderCandidateSession['status']
  idleMs: number
  idleDays: number
}

const MS_PER_DAY = 86_400_000
const DEFAULT_STALE_DAYS = 3
const UNFINISHED_STATUSES = new Set<ReminderCandidateSession['status']>(['running', 'waiting', 'paused', 'failed'])

export function findStaleUnsnoozedSessions(
  sessions: readonly ReminderCandidateSession[],
  options?: { now?: number; thresholdDays?: number }
): StaleSessionReminder[] {
  const now = options?.now ?? Date.now()
  const thresholdMs = Math.max(1, options?.thresholdDays ?? DEFAULT_STALE_DAYS) * MS_PER_DAY
  const reminders: StaleSessionReminder[] = []

  for (const session of sessions) {
    if (session.archivedAt !== undefined) continue
    if (!UNFINISHED_STATUSES.has(session.status)) continue
    if (session.snoozedUntil !== undefined && session.snoozedUntil > now) continue

    const idleMs = Math.max(0, now - session.updatedAt)
    if (idleMs < thresholdMs) continue

    reminders.push({
      sessionId: session.id,
      title: session.title,
      status: session.status,
      idleMs,
      idleDays: Math.floor(idleMs / MS_PER_DAY)
    })
  }

  return reminders.toSorted((a, b) => {
    if (b.idleMs !== a.idleMs) return b.idleMs - a.idleMs
    return a.sessionId.localeCompare(b.sessionId)
  })
}
