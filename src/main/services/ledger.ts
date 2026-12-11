/*
 * Persistent 90-day outbound network ledger for Skribly Agent (W3-A-T21). Stores one JSONL line per outbound
 * network event under userData (`network-ledger.jsonl`) with owner-only permissions (0600), prunes entries older
 * than 90 days on read and write, and formats JSON or CSV exports. Imports nothing from Electron so tests run
 * directly in Node; services/settings.ts registers the lazy file path resolver at startup.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { NetworkLedgerEntry } from '@shared/privacy'

export const LEDGER_RETENTION_DAYS = 90
export const LEDGER_RETENTION_MS = LEDGER_RETENTION_DAYS * 24 * 60 * 60 * 1000
const LEDGER_MAX_ENTRIES = 10_000

let pathResolver: (() => string | undefined) | null = null
let memoryEntries: NetworkLedgerEntry[] = []

export function registerLedgerPath(resolve: () => string | undefined): void {
  pathResolver = resolve
}

export function clearLedgerForTests(): void {
  memoryEntries = []
  pathResolver = null
}

function resolveFilePath(): string | undefined {
  if (!pathResolver) return undefined
  try {
    return pathResolver()
  } catch {
    return undefined
  }
}

function isWithinRetention(entry: NetworkLedgerEntry, now: number): boolean {
  return now - entry.last <= LEDGER_RETENTION_MS
}

function parseJsonl(raw: string, now: number): NetworkLedgerEntry[] {
  const out: NetworkLedgerEntry[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed) as Partial<NetworkLedgerEntry>
      if (typeof parsed.id !== 'string' || typeof parsed.host !== 'string' || typeof parsed.last !== 'number') {
        continue
      }
      const entry: NetworkLedgerEntry = {
        id: parsed.id,
        host: parsed.host,
        blocked: parsed.blocked === true,
        first: typeof parsed.first === 'number' ? parsed.first : parsed.last,
        last: parsed.last,
        bytesOut: typeof parsed.bytesOut === 'number' && Number.isFinite(parsed.bytesOut) ? parsed.bytesOut : 0,
        bytesIn: typeof parsed.bytesIn === 'number' && Number.isFinite(parsed.bytesIn) ? parsed.bytesIn : 0,
        ...(typeof parsed.taskId === 'string' && parsed.taskId ? { taskId: parsed.taskId } : {}),
        ...(typeof parsed.paneId === 'string' && parsed.paneId ? { paneId: parsed.paneId } : {})
      }
      if (isWithinRetention(entry, now)) {
        out.push(entry)
      }
    } catch {}
  }
  return out.slice(-LEDGER_MAX_ENTRIES)
}

function writeJsonl(filePath: string, entries: readonly NetworkLedgerEntry[]): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 })
  const body = entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : '')
  fs.writeFileSync(filePath, body, { encoding: 'utf8', mode: 0o600 })
  try {
    fs.chmodSync(filePath, 0o600)
  } catch {}
}

export function appendLedgerEntry(entry: NetworkLedgerEntry, now = Date.now()): void {
  const filePath = resolveFilePath()
  if (!filePath) {
    memoryEntries = [...memoryEntries.filter((e) => isWithinRetention(e, now)), entry].slice(-LEDGER_MAX_ENTRIES)
    return
  }
  const existing = fs.existsSync(filePath) ? parseJsonl(fs.readFileSync(filePath, 'utf8'), now) : []
  const next = [...existing, entry].slice(-LEDGER_MAX_ENTRIES)
  writeJsonl(filePath, next)
}

export function readLedgerEntries(now = Date.now()): NetworkLedgerEntry[] {
  const filePath = resolveFilePath()
  if (!filePath) {
    memoryEntries = memoryEntries.filter((e) => isWithinRetention(e, now))
    return [...memoryEntries].toReversed()
  }
  if (!fs.existsSync(filePath)) return []
  const raw = fs.readFileSync(filePath, 'utf8')
  const kept = parseJsonl(raw, now)
  const rawLineCount = raw.split('\n').filter((l) => l.trim().length > 0).length
  if (kept.length !== rawLineCount) {
    writeJsonl(filePath, kept)
  }
  return kept.toReversed()
}

function csvCell(value: string | number | boolean | undefined): string {
  const text = value === undefined ? '' : String(value)
  if (/[",\n\r]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`
  }
  return text
}

export function exportLedgerText(format: 'json' | 'csv', entries: readonly NetworkLedgerEntry[]): string {
  if (format === 'json') {
    return JSON.stringify(entries, null, 2) + '\n'
  }
  const header = 'id,host,blocked,bytesOut,bytesIn,first,last,taskId,paneId'
  const rows = entries.map((e) =>
    [
      csvCell(e.id),
      csvCell(e.host),
      csvCell(e.blocked),
      csvCell(e.bytesOut),
      csvCell(e.bytesIn),
      csvCell(new Date(e.first).toISOString()),
      csvCell(new Date(e.last).toISOString()),
      csvCell(e.taskId),
      csvCell(e.paneId)
    ].join(',')
  )
  return [header, ...rows].join('\n') + '\n'
}
