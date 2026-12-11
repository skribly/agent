/*
 * Unit tests for W3-A-T21 local privacy ledger (src/main/services/ledger.ts)
 * and network.ts integration: verifies allowed calls, offline-refused calls,
 * 90-day retention pruning, and local JSON export.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createPrivacyLedger, registerPrivacyLedger } from '../src/main/services/ledger'
import { netFetch, NetworkOffError, registerNetworkSwitch } from '../src/main/services/network'

const tempDirs: string[] = []

afterEach(() => {
  registerPrivacyLedger(null)
  registerNetworkSwitch(() => false)
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe('privacy ledger (W3-A-T21)', () => {
  it('records allowed outbound calls and offline-refused calls without sending anything offline', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'skribly-ledger-'))
    tempDirs.push(dir)
    const filePath = join(dir, 'privacy-ledger.json')

    let now = 1_700_000_000_000
    const ledger = createPrivacyLedger({ filePath, clock: () => now })
    registerPrivacyLedger(ledger)

    registerNetworkSwitch(() => false)
    let transportCalls = 0
    await netFetch(
      'trackers',
      'https://tracker.skribly.pl/api/v1/issues',
      { method: 'POST', body: JSON.stringify({ title: 'Demo' }) },
      async () => {
        transportCalls += 1
        return new Response('{"ok":true}', { status: 201, headers: { 'content-length': '11' } })
      }
    )
    expect(transportCalls).toBe(1)

    registerNetworkSwitch(() => true)
    await expect(
      netFetch('trackers', 'https://tracker.skribly.pl/api/v1/issues', { method: 'GET' }, async () => {
        transportCalls += 1
        return new Response('should not run')
      })
    ).rejects.toBeInstanceOf(NetworkOffError)
    expect(transportCalls).toBe(1)

    const entries = ledger.list()
    expect(entries.length).toBe(2)
    expect(entries[0]).toMatchObject({ host: 'tracker.skribly.pl', blocked: true, bytesOut: 0, bytesIn: 0 })
    expect(entries[1]).toMatchObject({ host: 'tracker.skribly.pl', blocked: false, status: 201, bytesIn: 11 })
    expect(entries[1].bytesOut).toBeGreaterThan(0)

    const reloaded = createPrivacyLedger({ filePath, clock: () => now })
    expect(reloaded.list().length).toBe(2)

    now += 91 * 24 * 60 * 60 * 1000
    expect(reloaded.prune(now)).toBe(2)
    expect(reloaded.list().length).toBe(0)
  })
})
