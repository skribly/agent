/*
 * The Skribly Tracker the session of a task is reported to: the address and the token of the account chosen in the
 * project's settings. There is none while the reporting is off for the project, when its tracker is of another kind or
 * when the account has no token, so every service that talks about sessions stops at the same switch. There is none
 * either when the task did not come from that very account: the key of a task from another tracker, or from before the
 * project changed its tracker, could name somebody else's issue there.
 */
import { getSecret } from '../store'
import { getProject } from './projects'
import { readTaskMeta, taskDir } from './tasks'
import { isTrackerSessionReportingEnabled, type TrackerSessionTarget } from './tracker-sessions'
import { listAccounts } from './trackers'

export interface TaskTrackerTarget extends TrackerSessionTarget {
  account: string
}

export async function trackerTarget(projectId: string, key: string): Promise<TaskTrackerTarget | undefined> {
  if (!isTrackerSessionReportingEnabled(projectId)) return undefined
  const { path, config } = getProject(projectId)
  const account = config.trackerId ? listAccounts().find((a) => a.id === config.trackerId) : undefined
  if (!account || account.kind !== 'skribly') return undefined
  if (readTaskMeta(taskDir(path, key))?.trackerId !== account.id) return undefined
  const token = await getSecret(`tracker:${account.id}`)
  if (!token) return undefined
  return { baseUrl: account.url || 'http://localhost:8100', token, projectId, account: account.id }
}
