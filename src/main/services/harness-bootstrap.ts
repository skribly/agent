/*
 * Composes ObservableHarnessRuntime, deduplicated Skribly Tracker sync,
 * daily digest generation, and renderer status-bar view models into a single
 * main-process harness controller with unified disposal.
 */

import { buildHarnessStatusView, type HarnessStatusViewModel } from '../../shared/harness-status-view'
import {
  evaluateHarnessBudgetGuard,
  summarizeHarnessHealth,
  type HarnessBudgetGuardDecision,
  type HarnessHealthSummary
} from './harness-budget-guard'
import { buildHarnessDailyDigest, type HarnessDigestReport } from './harness-digest'
import { createObservableHarnessRuntime, type ObservableHarnessRuntime } from './harness-events'
import { createHarnessHandoffQueue, type HarnessHandoffQueue } from './harness-handoff-queue'
import type { HarnessRuntimeOptions, HarnessSnapshot } from './harness-runtime'
import { attachHarnessTrackerSync, type TrackerSyncPort } from './harness-tracker-sync'

export interface HarnessBootstrapOptions {
  runtime?: HarnessRuntimeOptions
  tracker?: TrackerSyncPort
  locale?: 'pl' | 'en'
  onStatusChange?: (view: HarnessStatusViewModel) => void
}

export interface HarnessBootstrap {
  runtime: ObservableHarnessRuntime
  handoffs: HarnessHandoffQueue
  getStatusView(locale?: 'pl' | 'en'): HarnessStatusViewModel
  getDailyDigest(date: string, locale?: 'pl' | 'en'): HarnessDigestReport
  checkBudget(estimatedNextCostUsd?: number): HarnessBudgetGuardDecision
  getHealth(estimatedNextCostUsd?: number): HarnessHealthSummary
  dispose(): void
}

function statusFromSnapshot(
  snapshot: HarnessSnapshot,
  dailyBudgetUsd: number | undefined,
  locale: 'pl' | 'en'
): HarnessStatusViewModel {
  let runningCount = 0
  let waitingCount = 0

  for (const session of snapshot.sessions) {
    if (session.status === 'running') runningCount += 1
    else if (session.status === 'waiting') waitingCount += 1
  }

  return buildHarnessStatusView(
    {
      runningCount,
      waitingCount,
      conflictCount: snapshot.conflicts.length,
      totalCostUsd: snapshot.totalCostUsd,
      dailyBudgetUsd
    },
    locale
  )
}

export function createHarnessBootstrap(options?: HarnessBootstrapOptions): HarnessBootstrap {
  const defaultLocale = options?.locale ?? 'en'
  const dailyBudgetUsd = options?.runtime?.dailyBudgetUsd
  const runtime = createObservableHarnessRuntime(options?.runtime)
  const handoffs = createHarnessHandoffQueue()
  const unsubscribers: Array<() => void> = []

  if (options?.tracker) {
    unsubscribers.push(attachHarnessTrackerSync(runtime, options.tracker))
  }

  if (options?.onStatusChange) {
    const notify = options.onStatusChange
    unsubscribers.push(
      runtime.subscribe((event) => {
        if (event.type !== 'snapshot') return
        notify(statusFromSnapshot(event.snapshot, dailyBudgetUsd, defaultLocale))
      })
    )
  }

  return {
    runtime,
    handoffs,
    getStatusView(locale = defaultLocale) {
      return statusFromSnapshot(runtime.getSnapshot(), dailyBudgetUsd, locale)
    },
    getDailyDigest(date, locale = defaultLocale) {
      return buildHarnessDailyDigest(runtime.getSnapshot(), { date, locale })
    },
    checkBudget(estimatedNextCostUsd = 0) {
      return evaluateHarnessBudgetGuard(runtime.getSnapshot(), {
        dailyBudgetUsd: dailyBudgetUsd ?? 0,
        estimatedNextCostUsd
      })
    },
    getHealth(estimatedNextCostUsd = 0) {
      return summarizeHarnessHealth(runtime.getSnapshot(), {
        dailyBudgetUsd: dailyBudgetUsd ?? 0,
        estimatedNextCostUsd
      })
    },
    dispose() {
      for (const unsubscribe of unsubscribers.splice(0)) {
        unsubscribe()
      }
    }
  }
}
