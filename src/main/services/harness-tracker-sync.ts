/*
 * Subscribes to ObservableHarnessRuntime and synchronises issue-linked agent
 * sessions to Skribly Tracker via a deduplicated client port, skipping sessions
 * without an issueKey and suppressing duplicate unchanged payloads.
 */

import type { ObservableHarnessRuntime } from './harness-events'
import type { HarnessSessionRecord } from './harness-runtime'

export interface TrackerSyncedSession {
  sessionId: string
  issueKey: string
  agent: string
  model: string
  status: HarnessSessionRecord['status']
  totalTokens: number
  costUsd: number
  filesChangedCount: number
}

export interface TrackerSyncPort {
  pushSession(payload: TrackerSyncedSession): Promise<void> | void
}

function fingerprintOf(payload: TrackerSyncedSession): string {
  return [
    payload.sessionId,
    payload.issueKey,
    payload.status,
    payload.totalTokens,
    payload.costUsd,
    payload.filesChangedCount
  ].join('|')
}

export function attachHarnessTrackerSync(runtime: ObservableHarnessRuntime, port: TrackerSyncPort): () => void {
  const lastSent = new Map<string, string>()

  return runtime.subscribe((event) => {
    if (event.type !== 'snapshot') return
    for (const session of event.snapshot.sessions) {
      const issueKey = session.issueKey?.trim()
      if (!issueKey) continue

      const payload: TrackerSyncedSession = {
        sessionId: session.id,
        issueKey,
        agent: session.agent,
        model: session.model,
        status: session.status,
        totalTokens: session.inputTokens + session.outputTokens,
        costUsd: session.costUsd,
        filesChangedCount: session.touchedFiles.length
      }

      const fp = fingerprintOf(payload)
      if (lastSent.get(session.id) === fp) continue
      lastSent.set(session.id, fp)
      void Promise.resolve(port.pushSession(payload)).catch(() => undefined)
    }
  })
}
