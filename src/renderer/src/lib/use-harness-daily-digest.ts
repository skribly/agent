/*
 * Loads the localized daily multi-agent harness digest over IPC via
 * HARNESS_IPC_CHANNELS.getDigest and refreshes it on live status updates,
 * returning null safely when no IPC client is present.
 */

import { useEffect, useState } from 'react'
import { HARNESS_IPC_CHANNELS, type HarnessDigestRequest } from '@shared/harness-ipc'
import type { HarnessRendererClient } from './use-harness-status'

export interface HarnessDigestSummary {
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

export interface HarnessDailyDigestOptions {
  date: string
  locale?: 'pl' | 'en'
  client?: HarnessRendererClient | null
}

export function useHarnessDailyDigest(options: HarnessDailyDigestOptions): HarnessDigestSummary | null {
  const locale = options.locale ?? 'en'
  const [digest, setDigest] = useState<HarnessDigestSummary | null>(null)

  useEffect(() => {
    const client = options.client
    if (!client) return undefined

    let active = true
    const load = () => {
      void client
        .invoke<HarnessDigestRequest, HarnessDigestSummary>(HARNESS_IPC_CHANNELS.getDigest, {
          date: options.date,
          locale
        })
        .then((report) => {
          if (active && report && typeof report.markdown === 'string') setDigest(report)
          return undefined
        })
        .catch(() => undefined)
    }

    load()
    const unsubscribe = client.subscribe(HARNESS_IPC_CHANNELS.statusChanged, () => {
      load()
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [options.client, options.date, locale])

  return digest
}
