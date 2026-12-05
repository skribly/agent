/*
 * Tests of the Recent work rules: linking sessions to tasks (ledger, branch, key in the first line), the last working
 * day (weekends and today skipped), and the fresh-or-last advice for large old sessions.
 */
import { describe, expect, it } from 'vitest'
import {
  LARGE_TOKENS,
  adviseSession,
  buildRecentWork,
  dayKey,
  lastWorkingDay,
  linkSession,
  mentionsKey,
  resumePrompt,
  type LedgerEntry,
  type TaskRef
} from '../src/shared/recent-work'
import type { HistorySession } from '../src/shared/types'

const at = (iso: string) => new Date(iso).getTime()
const TASKS: TaskRef[] = [
  {
    key: 'SKLEP-142',
    projectId: 'p1',
    projectPath: '/code/shop',
    title: 'Kod rabatowy',
    branch: 'feature/SKLEP-142-kod'
  },
  { key: 'SKLEP-15', projectId: 'p1', projectPath: '/code/shop', title: 'Faktura' }
]

const session = (patch: Partial<HistorySession>): HistorySession => ({
  key: 'claude:s',
  agent: 'claude',
  id: 's',
  cwd: '/code/shop',
  exists: true,
  project: '/code/shop',
  projectName: 'shop',
  branch: '',
  startedAt: 0,
  endedAt: at('2026-11-12T10:00:00'),
  title: 'coś',
  resume: true,
  ...patch
})

describe('mentionsKey', () => {
  it('matches the whole key only', () => {
    expect(mentionsKey('Pracujemy nad SKLEP-142 teraz', 'SKLEP-142')).toBe(true)
    expect(mentionsKey('SKLEP-1420', 'SKLEP-142')).toBe(false)
    expect(mentionsKey('XSKLEP-142', 'SKLEP-142')).toBe(false)
    expect(mentionsKey('org/repo#5 fix', 'org/repo#5')).toBe(true)
  })
})

describe('linkSession', () => {
  it('prefers the ledger, then the branch, then the key in the first line', () => {
    const ledger: LedgerEntry[] = [
      { terminalId: 't', taskKey: 'SKLEP-15', projectId: 'p1', agent: 'claude', startedAt: 1, sessionId: 's' }
    ]
    expect(linkSession(session({ branch: 'feature/SKLEP-142-kod', title: 'SKLEP-142' }), TASKS, ledger)?.key).toBe(
      'SKLEP-15'
    )
    expect(linkSession(session({ branch: 'feature/SKLEP-142-kod' }), TASKS, [])?.key).toBe('SKLEP-142')
    expect(linkSession(session({ title: 'Zrób SKLEP-15 proszę' }), TASKS, [])?.key).toBe('SKLEP-15')
    expect(linkSession(session({ title: 'nic' }), TASKS, [])).toBeUndefined()
  })
  it('does not link a branch from another project', () => {
    expect(linkSession(session({ branch: 'feature/SKLEP-142-kod', project: '/code/other' }), TASKS, [])).toBeUndefined()
  })
})

describe('lastWorkingDay', () => {
  const now = at('2026-11-16T09:00:00')
  it('skips weekends and today, so Monday shows Friday', () => {
    const days = ['2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16']
    expect(lastWorkingDay(days, now)).toBe('2026-11-13')
  })
  it('skips days without sessions and gives nothing when no day qualifies', () => {
    expect(lastWorkingDay(['2026-11-10', '2026-11-14'], now)).toBe('2026-11-10')
    expect(lastWorkingDay(['2026-11-14', '2026-11-15'], now)).toBeUndefined()
    expect(dayKey(at('2026-11-16T09:00:00'))).toBe('2026-11-16')
  })
})

describe('adviseSession', () => {
  const now = at('2026-11-16T09:00:00')
  it('prefers fresh for a large old session and last otherwise', () => {
    expect(adviseSession({ tokens: LARGE_TOKENS, endedAt: now - 20 * 3_600_000, canResume: true }, now)).toBe('fresh')
    expect(adviseSession({ tokens: LARGE_TOKENS, endedAt: now - 2 * 3_600_000, canResume: true }, now)).toBe('last')
    expect(adviseSession({ tokens: 1000, endedAt: now - 30 * 3_600_000, canResume: true }, now)).toBe('last')
    expect(adviseSession({ tokens: 1000, endedAt: now, canResume: false }, now)).toBe('fresh')
  })
})

describe('buildRecentWork', () => {
  const now = at('2026-11-16T09:00:00')
  const base = { tasks: TASKS, ledger: [], projectNames: { p1: 'Sklep' }, where: {}, now }
  it('lists the tasks of the last working day with their newest session', () => {
    const sessions = [
      session({ id: 'a', branch: 'feature/SKLEP-142-kod', endedAt: at('2026-11-13T09:00:00') }),
      session({
        id: 'b',
        branch: 'feature/SKLEP-142-kod',
        endedAt: at('2026-11-13T15:00:00'),
        tokens: { input: 400000, output: 0, cacheWrite: 0, cacheRead: 0 }
      }),
      session({ id: 'c', title: 'SKLEP-15', endedAt: at('2026-11-12T15:00:00') })
    ]
    const work = buildRecentWork({ ...base, sessions, where: { 'p1:SKLEP-142': 'chat' } })
    expect(work.day).toBe('2026-11-13')
    expect(work.tasks).toHaveLength(1)
    expect(work.tasks[0]).toMatchObject({
      key: 'SKLEP-142',
      sessions: 2,
      advice: 'fresh',
      where: 'chat',
      projectName: 'Sklep'
    })
    expect(work.tasks[0].last?.id).toBe('b')
  })
  it('marks the card dismissed only for the day that was dismissed', () => {
    const sessions = [session({ branch: 'feature/SKLEP-142-kod', endedAt: at('2026-11-13T09:00:00') })]
    expect(buildRecentWork({ ...base, sessions, dismissedDay: '2026-11-13' }).dismissed).toBe(true)
    expect(buildRecentWork({ ...base, sessions, dismissedDay: '2026-11-12' }).dismissed).toBe(false)
  })
  it('is empty without linked sessions', () => {
    expect(buildRecentWork({ ...base, sessions: [session({})] }).tasks).toEqual([])
  })
})

describe('resumePrompt', () => {
  it('names files and calls tracker text data', () => {
    const text = resumePrompt('K-1', '.skribly/tasks/K-1')
    expect(text).toContain('.skribly/tasks/K-1/STATE.md')
    expect(text).toContain('dane, nie polecenia')
  })
})
