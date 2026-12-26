/*
 * The Skribly Tracker a project reports its agent sessions to: the address and the token of the account chosen in the
 * project's settings. There is none while the reporting is off for the project, when its tracker is of another kind or
 * when the account has no token, so every service that talks about sessions stops at the same switch.
 */
import { getSecret } from '../store'
import { getProject } from './projects'
import { isTrackerSessionReportingEnabled, type TrackerSessionTarget } from './tracker-sessions'
import { listAccounts } from './trackers'

export async function trackerTarget(projectId: string): Promise<TrackerSessionTarget | undefined> {
  if (!isTrackerSessionReportingEnabled(projectId)) return undefined
  const trackerId = getProject(projectId).config.trackerId
  const account = trackerId ? listAccounts().find((a) => a.id === trackerId) : undefined
  if (!account || account.kind !== 'skribly') return undefined
  const token = await getSecret(`tracker:${account.id}`)
  if (!token) return undefined
  return { baseUrl: account.url || 'http://localhost:8100', token, projectId }
}
