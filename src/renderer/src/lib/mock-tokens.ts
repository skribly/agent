/*
 * Demo data of the tokens of a task: WEB-142 has two sessions (one large that ended a day ago, so the advice to start
 * fresh shows), WEB-151 one small session, any other task none. It is attached to mockApi in ./mock.
 */

import type { Api, TaskTokens } from '@shared/types'
import { buildTaskTokens } from '@shared/task-tokens'

type TokensApi = Pick<Api, 'taskTokens'>

const HOUR = 3_600_000

export function createTokensMockApi(): TokensApi {
  return {
    async taskTokens(key) {
      const now = Date.now()
      const empty: TaskTokens = { sessions: [], tokens: 0 }
      if (key === 'WEB-142')
        return buildTaskTokens(
          [
            {
              agent: 'claude',
              id: 'a1b2c3d4-0000-4000-8000-000000000001',
              title: 'Zrób WEB-142: synchronizacja ulubionych',
              startedAt: now - 30 * HOUR,
              endedAt: now - 26 * HOUR,
              effort: 'high',
              detail: {
                models: {
                  'claude-opus-5-5': { input: 4200, output: 61000, cacheWrite: 180000, cacheRead: 2_400_000 },
                  'claude-haiku-5-5': { input: 900, output: 5000, cacheWrite: 0, cacheRead: 0 }
                },
                lastTs: now - 26 * HOUR,
                context: 212_000,
                messages: 148
              }
            },
            {
              agent: 'claude',
              id: 'a1b2c3d4-0000-4000-8000-000000000009',
              title: 'Szkic komentarza',
              startedAt: now - 28 * HOUR,
              endedAt: now - 27.5 * HOUR,
              effort: 'low',
              detail: {
                models: { 'claude-haiku-5-5': { input: 3000, output: 2200, cacheWrite: 14000, cacheRead: 30000 } },
                lastTs: now - 27.5 * HOUR,
                context: 17_000,
                messages: 6
              }
            }
          ],
          now
        )
      if (key === 'WEB-151')
        return buildTaskTokens(
          [
            {
              agent: 'codex',
              id: 'a1b2c3d4-0000-4000-8000-000000000004',
              title: 'WEB-151 filtry linii',
              startedAt: now - 5 * HOUR,
              endedAt: now - 4 * HOUR,
              totals: { input: 12000, output: 4000, cacheWrite: 0, cacheRead: 50000 }
            }
          ],
          now
        )
      return empty
    }
  }
}
