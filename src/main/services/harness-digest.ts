/*
 * Formats a bilingual (PL/EN) daily digest from a live HarnessSnapshot,
 * summarizing finished, running, waiting, and failed sessions, total tokens,
 * USD spend, active file conflicts, and linked Tracker issues.
 */

import type { HarnessSnapshot } from './harness-runtime'

export interface HarnessDigestReport {
  date: string
  finished: number
  running: number
  waiting: number
  failed: number
  totalTokens: number
  totalCostUsd: number
  conflictCount: number
  linkedIssues: string[]
  markdown: string
}

export function buildHarnessDailyDigest(
  snapshot: HarnessSnapshot,
  options: { date: string; locale?: 'pl' | 'en' }
): HarnessDigestReport {
  const isPl = options.locale === 'pl'
  let finished = 0
  let running = 0
  let waiting = 0
  let failed = 0
  let totalTokens = 0
  const issueSet = new Set<string>()

  for (const session of snapshot.sessions) {
    if (session.status === 'finished') finished += 1
    else if (session.status === 'running') running += 1
    else if (session.status === 'waiting') waiting += 1
    else failed += 1

    totalTokens += session.inputTokens + session.outputTokens
    if (session.issueKey?.trim()) issueSet.add(session.issueKey.trim())
  }

  const linkedIssues = [...issueSet].toSorted((a, b) => a.localeCompare(b))
  const lines = [
    isPl ? `# Raport dzienny agentów — ${options.date}` : `# Agent daily digest — ${options.date}`,
    '',
    isPl
      ? `- Ukończone: ${finished} · Aktywne: ${running} · Czekające: ${waiting} · Błędy: ${failed}`
      : `- Finished: ${finished} · Running: ${running} · Waiting: ${waiting} · Failed: ${failed}`,
    isPl
      ? `- Tokeny: ${totalTokens} · Koszt: $${snapshot.totalCostUsd.toFixed(4)}`
      : `- Tokens: ${totalTokens} · Cost: $${snapshot.totalCostUsd.toFixed(4)}`,
    isPl
      ? `- Aktywne konflikty plików: ${snapshot.conflicts.length}`
      : `- Active file conflicts: ${snapshot.conflicts.length}`,
    isPl
      ? `- Zadania Trackera: ${linkedIssues.join(', ') || 'brak'}`
      : `- Linked Tracker issues: ${linkedIssues.join(', ') || 'none'}`
  ]

  return {
    date: options.date,
    finished,
    running,
    waiting,
    failed,
    totalTokens,
    totalCostUsd: snapshot.totalCostUsd,
    conflictCount: snapshot.conflicts.length,
    linkedIssues,
    markdown: lines.join('\n')
  }
}
