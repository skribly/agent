/*
 * Demo data of the subscription limits: Claude Code with the recorder installed (5-hour window at 42%, weekly at
 * 81%, so the warning tone shows) and Codex on a plus plan. Installing and removing the recorder only changes the
 * demo state. It is attached to mockApi in ./mock.
 */

import type { Api } from '@shared/types'
import type { LimitsRecorderState, PlanLimitsReport } from '@shared/plan-limits'

type LimitsApi = Pick<Api, 'planLimits' | 'limitsRecorder'>

const HOUR = 3_600_000
const SETTINGS_FILE = '/Users/demo/.claude/settings.json'

export function createLimitsMockApi(): LimitsApi {
  let installed = true
  const state = (): LimitsRecorderState => ({
    status: installed ? 'installed' : 'none',
    settingsFile: SETTINGS_FILE,
    nodeAvailable: true
  })
  return {
    async planLimits() {
      const now = Date.now()
      const report: PlanLimitsReport = {
        agents: [
          {
            agent: 'codex',
            at: now - 20 * 60_000,
            stale: false,
            plan: 'plus',
            windows: [
              { id: 'primary', minutes: 300, usedPercent: 12, resetsAt: now + 3 * HOUR },
              { id: 'secondary', minutes: 10_080, usedPercent: 34, resetsAt: now + 90 * HOUR }
            ]
          }
        ]
      }
      if (installed)
        report.agents.unshift({
          agent: 'claude',
          at: now - 5 * 60_000,
          stale: false,
          windows: [
            { id: 'five_hour', minutes: 300, usedPercent: 42, resetsAt: now + 2 * HOUR },
            { id: 'seven_day', minutes: 10_080, usedPercent: 81, resetsAt: now + 50 * HOUR }
          ]
        })
      return report
    },
    async limitsRecorder(action) {
      if (action === 'install') installed = true
      if (action === 'remove') installed = false
      return state()
    }
  }
}
