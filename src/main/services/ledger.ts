/*
 * Local-first outbound network privacy ledger for Skribly Agent (W3-A-T21).
 * Records every outbound request that passes through network.ts (and every
 * offline-refused call) with host, NetworkId, bytes out/in, timestamp, status,
 * and optional task/pane context. Retains entries for 90 days locally and
 * never transmits ledger contents off the machine.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { NetworkId } from '@shared/privacy'

export const LEDGER_RETENTION_DAYS = 90
const MS_PER_DAY = 24 * 60 * 60 * 1000

export type PrivacyLedgerEntry = {
  at: number
  id: NetworkId
  host: string
  method: string
  blocked: boolean
  status: number | null
  bytesOut: number
  bytesIn: number
  context?: string
}

export type PrivacyLedger = {
  record(entry: Omit<PrivacyLedgerEntry, 'at'> & { at?: number }): PrivacyLedgerEntry
  list(limit?: number): PrivacyLedgerEntry[]
  prune(nowMs?: number): number
  exportJson(): string
  clear(): void
}

export function createPrivacyLedger(
  options: { filePath?: string; retentionDays?: number; clock?: () => number } = {}
): PrivacyLedger {
  const retentionMs = (options.retentionDays ?? LEDGER_RETENTION_DAYS) * MS_PER_DAY
  const clock = options.clock ?? Date.now
  const entries: PrivacyLedgerEntry[] = []

  if (options.filePath && existsSync(options.filePath)) {
    try {
      const parsed = JSON.parse(readFileSync(options.filePath, 'utf8'))
      if (Array.isArray(parsed)) {
        for (const item of parsed) entries.push(item as PrivacyLedgerEntry)
      }
    } catch {
      entries.length = 0
    }
  }

  const persist = (): void => {
    if (!options.filePath) return
    mkdirSync(dirname(options.filePath), { recursive: true })
    writeFileSync(options.filePath, JSON.stringify(entries, null, 2), 'utf8')
  }

  const prune = (nowMs = clock()): number => {
    const cutoff = nowMs - retentionMs
    const before = entries.length
    let writeIdx = 0
    for (let i = 0; i < entries.length; i += 1) {
      if (entries[i].at >= cutoff) {
        entries[writeIdx] = entries[i]
        writeIdx += 1
      }
    }
    entries.length = writeIdx
    const removed = before - entries.length
    if (removed > 0) persist()
    return removed
  }

  return {
    record(input) {
      const entry: PrivacyLedgerEntry = {
        at: input.at ?? clock(),
        id: input.id,
        host: input.host,
        method: input.method,
        blocked: input.blocked,
        status: input.status,
        bytesOut: Math.max(0, input.bytesOut),
        bytesIn: Math.max(0, input.bytesIn),
        ...(input.context ? { context: input.context } : {})
      }
      entries.push(entry)
      prune(entry.at)
      persist()
      return entry
    },

    list(limit = 500) {
      prune()
      return entries.slice(-Math.max(1, limit)).toReversed()
    },

    prune,

    exportJson() {
      prune()
      return JSON.stringify(entries, null, 2)
    },

    clear() {
      entries.length = 0
      persist()
    }
  }
}

let activeLedger: PrivacyLedger | null = null

export function registerPrivacyLedger(ledger: PrivacyLedger | null): void {
  activeLedger = ledger
}

export function getPrivacyLedger(): PrivacyLedger | null {
  return activeLedger
}

export function recordLedgerEvent(entry: Omit<PrivacyLedgerEntry, 'at'> & { at?: number }): void {
  activeLedger?.record(entry)
}
