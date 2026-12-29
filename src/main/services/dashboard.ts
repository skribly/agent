/*
 * Builds the dashboard data shown by the renderer.
 * It combines activity statistics, projects, and active terminal information into one view model.
 * Commits are counted by the activity module: Skribly projects and repositories from the chosen folders, all branches,
 * every identity of the person (emails from git, Git accounts and settings), without duplicates.
 */
import type { DashboardData } from '@shared/types'
import { getActivity } from './activity'
import { listProjects } from './projects'
import { listTerminals } from './pty'
import { localTasks } from './tasks'
import { emptyReport } from '@shared/usage'
import { activeProjects } from '@shared/project-archive'
import { usageRootsFor } from '@shared/history-consent'
import { currentPrices } from './cost'
import { ensureHistoryConsent } from './history-consent'
import { usageReport } from './usage'

export async function dashboard(): Promise<DashboardData> {
  const projects = activeProjects(listProjects())
  const terminals = listTerminals()
  const activity = await getActivity().catch(() => undefined)
  const days = (activity?.days || []).slice(-14)
  return {
    projects: projects.length,
    runningAgents: terminals.filter((t) => t.kind !== 'shell' && t.status === 'working').length,
    waitingAgents: terminals.filter((t) => !t.hidden && (t.status === 'blocked' || t.status === 'done')).length,
    openTasks: localTasks().filter((t) => t.stage !== 'gotowe').length,
    commitsWeek: days.slice(-7).reduce((s, d) => s + (d.counts.local || 0), 0),
    activity: days.map((d) => ({ date: d.date, commits: d.counts.local || 0 })),
    usage: await usageReport(currentPrices(), usageRootsFor(await ensureHistoryConsent({ ask: true }))).catch(() =>
      emptyReport()
    ),
    recent: (activity?.recent || []).slice(0, 10)
  }
}
