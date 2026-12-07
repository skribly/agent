/*
 * Demo data of the Recent work card: three tasks worked on during the last working day (a Monday shows Friday), one
 * of them with a large old session so that "fresh" is preselected. Dismissing and restoring the card and remembering
 * terminal or chat work in memory. It is attached to mockApi in ./mock.
 */

import type { Api, RecentWork, ResumeWhere } from '@shared/types'
import { dayKey, isWeekend } from '@shared/recent-work'
import { emitLocal } from './api'

type RecentApi = Pick<Api, 'recentWork' | 'recentWorkDismiss' | 'recentWorkRestore' | 'recentWorkWhere'>

const HOUR = 3_600_000
let dismissedDay: string | undefined
const where: Record<string, ResumeWhere> = {}

function lastWorkday(now: number): number {
  let t = now - 24 * HOUR
  while (isWeekend(dayKey(t))) t -= 24 * HOUR
  return t
}

const pick = (key: string): ResumeWhere => where[`demo-web:${key}`] || 'terminal'

function build(): RecentWork {
  const base = lastWorkday(Date.now())
  const day = dayKey(base)
  const at = (hour: number) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).getTime()
  const tasks: RecentWork['tasks'] = [
    {
      key: 'WEB-142',
      projectId: 'demo-web',
      projectName: 'transit-board',
      title: 'Synchronizacja ulubionych przystanków',
      rel: '.skribly/tasks/WEB-142',
      sessions: 2,
      last: {
        agent: 'claude',
        id: 'a1b2c3d4-0000-4000-8000-000000000001',
        endedAt: at(17),
        title: 'Zrób WEB-142: synchronizacja ulubionych',
        tokens: 84_000,
        canResume: true
      },
      advice: 'last',
      where: pick('WEB-142')
    },
    {
      key: 'WEB-151',
      projectId: 'demo-web',
      projectName: 'transit-board',
      title: 'Zapamiętywanie filtrów linii',
      rel: '.skribly/tasks/WEB-151',
      sessions: 1,
      last: {
        agent: 'claude',
        id: 'a1b2c3d4-0000-4000-8000-000000000002',
        endedAt: at(9),
        title: 'WEB-151 filtry linii',
        tokens: 612_000,
        canResume: true
      },
      advice: 'fresh',
      where: pick('WEB-151')
    },
    {
      key: '2047',
      projectId: 'demo-api',
      projectName: 'api-django',
      title: 'Eksport opóźnień do CSV',
      rel: '.skribly/tasks/2047',
      sessions: 1,
      last: {
        agent: 'codex',
        id: 'a1b2c3d4-0000-4000-8000-000000000003',
        endedAt: at(12),
        title: 'popraw 2047',
        tokens: 12_000,
        canResume: false
      },
      advice: 'fresh',
      where: pick('2047')
    }
  ]
  return { day, dismissed: dismissedDay === day, tasks }
}

export function createRecentMockApi(): RecentApi {
  return {
    async recentWork() {
      return structuredClone(build())
    },
    async recentWorkDismiss(day) {
      dismissedDay = day
      emitLocal('recent-work:changed', {})
    },
    async recentWorkRestore() {
      dismissedDay = undefined
      emitLocal('recent-work:changed', {})
    },
    async recentWorkWhere(opts) {
      where[`${opts.projectId}:${opts.key}`] = opts.where
    }
  }
}
