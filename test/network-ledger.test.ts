/*
 * Tests the persistent 90-day outbound network ledger (W3-A-T21): JSONL file creation with mode 0600, pruning of
 * entries older than 90 days, recording host only (no path or query), bytes out/in, timestamp, and task/pane context
 * through netFetch (once per call), a plain networkBlocked() that records nothing while guard() does, appending one
 * line per entry, skipping loopback calls, and JSON/CSV export formatting.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  clearLedgerForTests,
  exportLedgerText,
  LEDGER_RETENTION_MS,
  readLedgerEntries,
  registerLedgerPath
} from '../src/main/services/ledger'
import {
  guard,
  netFetch,
  NetworkOffError,
  networkBlocked,
  networkLedger,
  noteCall,
  registerNetworkSwitch
} from '../src/main/services/network'

let dir = ''

const okTransport = async () =>
  new Response('{"ok":true}', {
    status: 200,
    headers: { 'content-length': '11' }
  })

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-ledger-'))
  clearLedgerForTests()
  registerLedgerPath(() => path.join(dir, 'network-ledger.jsonl'))
  registerNetworkSwitch(() => false)
})

afterEach(() => {
  clearLedgerForTests()
  registerNetworkSwitch(() => false)
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('privacy ledger (W3-A-T21)', () => {
  it('persists JSONL with mode 0600, stores host only, and prunes entries older than 90 days', () => {
    const now = Date.now()
    const expired = now - LEDGER_RETENTION_MS - 1_000
    const recent = now - 60_000

    noteCall('updates', 'https://github.com/skribly/agent?token=secret', false, expired, { bytesOut: 0, bytesIn: 512 })
    noteCall('trackers', 'https://tracker.skribly.pl/api/v1/issues?secret=xyz', false, recent, {
      bytesOut: 120,
      bytesIn: 2048,
      taskId: 'DOCS-12',
      paneId: 'pane-1'
    })

    const filePath = path.join(dir, 'network-ledger.jsonl')
    expect(fs.existsSync(filePath)).toBe(true)
    const mode = process.platform === 'win32' ? 0o600 : fs.statSync(filePath).mode & 0o777
    expect(mode).toBe(0o600)

    const kept = readLedgerEntries(now)
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatchObject({
      id: 'trackers',
      host: 'tracker.skribly.pl',
      blocked: false,
      bytesOut: 120,
      bytesIn: 2048,
      taskId: 'DOCS-12',
      paneId: 'pane-1'
    })
    expect(JSON.stringify(kept)).not.toMatch(/secret/)
  })

  it('keeps networkBlocked free of side effects and records a blocked guard, skipping loopback', () => {
    registerNetworkSwitch(() => true)
    expect(networkBlocked('translation', 'https://translate.googleapis.com/x')).toBe(true)
    expect(networkBlocked('trackers', 'http://127.0.0.1:8100/api/v1/issues')).toBe(false)
    expect(networkLedger()).toHaveLength(0)

    expect(() => guard('translation', 'https://translate.googleapis.com/x')).toThrow(NetworkOffError)
    expect(() => guard('trackers', 'http://localhost:8100/api/v1/issues')).not.toThrow()

    const entries = networkLedger()
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      id: 'translation',
      host: 'translate.googleapis.com',
      blocked: true
    })
  })

  it('appends one line per entry without rewriting the earlier lines', () => {
    const filePath = path.join(dir, 'network-ledger.jsonl')
    noteCall('updates', 'https://github.com/a', false)
    const first = fs.readFileSync(filePath, 'utf8')
    noteCall('updates', 'https://github.com/b', false)
    const second = fs.readFileSync(filePath, 'utf8')
    expect(second.startsWith(first)).toBe(true)
    expect(second.trim().split('\n')).toHaveLength(2)
  })

  it('records bytes out, bytes in, and task/pane context through netFetch and exports JSON and CSV', async () => {
    const payload = JSON.stringify({ title: 'hello' })

    await netFetch(
      'trackers',
      'https://tracker.skribly.pl/api/v1/issues?secret=1',
      { method: 'POST', body: payload },
      okTransport,
      { taskId: 'CORE-7', paneId: 'pane-2' }
    )
    await netFetch('trackers', 'http://127.0.0.1:8100/api/v1/issues', undefined, okTransport)

    const entries = networkLedger()
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      id: 'trackers',
      host: 'tracker.skribly.pl',
      bytesOut: Buffer.byteLength(payload, 'utf8'),
      bytesIn: 11,
      taskId: 'CORE-7',
      paneId: 'pane-2'
    })

    const csv = exportLedgerText('csv', entries)
    expect(csv).toContain('id,host,blocked,bytesOut,bytesIn,first,last,taskId,paneId')
    expect(csv).toContain('trackers,tracker.skribly.pl,false,17,11,')
    expect(csv).toContain(',CORE-7,pane-2')

    const json = JSON.parse(exportLedgerText('json', entries)) as Array<{ host: string }>
    expect(json[0]?.host).toBe('tracker.skribly.pl')
  })

  it('writes a cell that starts like a formula as text in the CSV export', () => {
    const csv = exportLedgerText('csv', [
      {
        id: 'x',
        host: '=cmd',
        blocked: false,
        first: 0,
        last: 0,
        bytesOut: 1,
        bytesIn: 2,
        taskId: '@sum',
        paneId: '-1+1'
      }
    ])
    const row = csv.split('\n')[1] ?? ''
    expect(row.startsWith("x,'=cmd,false,1,2,")).toBe(true)
    expect(row.endsWith(",'@sum,'-1+1")).toBe(true)
  })
})
