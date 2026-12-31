/*
 * Renders a collapsible daily multi-agent harness report card in the Electron
 * renderer backed by useHarnessDailyDigest (with optional initialReport),
 * displaying session totals, USD spend, linked Tracker issues, and Markdown.
 */

import { useHarnessDailyDigest, type HarnessDigestSummary } from '../lib/use-harness-daily-digest'
import type { HarnessRendererClient } from '../lib/use-harness-status'

export function HarnessDigestCard({
  date,
  locale = 'en',
  client = null,
  initialReport = null
}: {
  date: string
  locale?: 'pl' | 'en'
  client?: HarnessRendererClient | null
  initialReport?: HarnessDigestSummary | null
}) {
  const live = useHarnessDailyDigest({ date, locale, client })
  const report = live ?? initialReport
  if (!report) return null

  const heading = `Raport dzienny agentów (${report.date})`

  return (
    <details className="harness-digest-card" data-conflicts={report.conflictCount}>
      <summary>
        <strong>{heading}</strong>
        <span>{` · Ukończone: ${report.finished}`}</span>
        <span>{` · $${report.totalCostUsd.toFixed(2)}`}</span>
      </summary>
      <div className="harness-digest-body">
        {report.linkedIssues.length > 0 ? <p>{`Zadania w Trackerze: ${report.linkedIssues.join(', ')}`}</p> : null}
        <pre>{report.markdown}</pre>
      </div>
    </details>
  )
}
