/*
 * Tests of the automatic limit brake rule (src/shared/limit-brake.ts), the `cost.brake` setting default and
 * normalization, queue skipping of held items, and the shared main-process limits reader (src/main/services/limit-brake.ts)
 * on a temporary data folder (including setting off, failed reads and title-bar/settings triggers).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_COST, normalizeCost } from '@shared/cost'
import { BRAKE_FIVE_HOUR, BRAKE_SEVEN_DAY, limitHold } from '@shared/limit-brake'
import { STALE_AFTER, type AgentLimits } from '@shared/plan-limits'
import { nextToStart } from '@shared/start-queue'
import type { QueueItem } from '@shared/types'

const NOW = Date.UTC(2026, 11, 7, 12, 0, 0)
const HOUR = 3_600_000
const DAY = 24 * HOUR

const claudeLimits = (windows: AgentLimits['windows'], overrides: Partial<AgentLimits> = {}): AgentLimits => ({
  agent: 'claude',
  at: NOW - 60_000,
  stale: false,
  windows,
  ...overrides
})

const state = vi.hoisted(() => ({
  dataDir: '',
  throwDir: false,
  brake: true,
  settingsListeners: new Set<() => void>()
}))

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/store', () => ({
  dataDir: () => {
    if (state.throwDir) throw new Error('disk unavailable')
    return state.dataDir
  }
}))
vi.mock('../src/main/services/settings', () => ({
  getSettings: () => ({ cost: { brake: state.brake } }),
  onSettingsChange: (listener: () => void) => {
    state.settingsListeners.add(listener)
    return () => state.settingsListeners.delete(listener)
  }
}))

const { claudeHold, onBrakeTrigger, readAppPlanLimits } = await import('../src/main/services/limit-brake')

describe('limitHold rule', () => {
  it('holds at 80% of five_hour and not at 79%', () => {
    const resetsAt = NOW + 2 * HOUR
    expect(limitHold(claudeLimits([{ id: 'five_hour', minutes: 300, usedPercent: 79, resetsAt }]), NOW)).toBeUndefined()
    expect(
      limitHold(claudeLimits([{ id: 'five_hour', minutes: 300, usedPercent: 79.9, resetsAt }]), NOW)
    ).toBeUndefined()
    expect(
      limitHold(claudeLimits([{ id: 'five_hour', minutes: 300, usedPercent: BRAKE_FIVE_HOUR, resetsAt }]), NOW)
    ).toEqual({
      window: 'five_hour',
      minutes: 300,
      usedPercent: 80,
      resetsAt
    })
  })

  it('holds at 90% of seven_day and not at 89%', () => {
    const resetsAt = NOW + 3 * DAY
    expect(
      limitHold(claudeLimits([{ id: 'seven_day', minutes: 10_080, usedPercent: 89, resetsAt }]), NOW)
    ).toBeUndefined()
    expect(
      limitHold(claudeLimits([{ id: 'seven_day', minutes: 10_080, usedPercent: BRAKE_SEVEN_DAY, resetsAt }]), NOW)
    ).toEqual({
      window: 'seven_day',
      minutes: 10_080,
      usedPercent: 90,
      resetsAt
    })
  })

  it('never holds on missing data, stale records or expired windows', () => {
    const future = NOW + HOUR
    expect(limitHold(undefined, NOW)).toBeUndefined()
    expect(limitHold(claudeLimits([]), NOW)).toBeUndefined()
    expect(
      limitHold(
        claudeLimits([{ id: 'five_hour', minutes: 300, usedPercent: 95, resetsAt: future }], { stale: true }),
        NOW
      )
    ).toBeUndefined()
    expect(
      limitHold(
        claudeLimits([{ id: 'five_hour', minutes: 300, usedPercent: 95, resetsAt: future }], {
          at: NOW - STALE_AFTER - 1,
          stale: false
        }),
        NOW
      )
    ).toBeUndefined()
    expect(
      limitHold(
        claudeLimits([{ id: 'five_hour', minutes: 300, usedPercent: 95, resetsAt: future }], {
          at: NOW - STALE_AFTER,
          stale: false
        }),
        NOW
      )
    ).toEqual({ window: 'five_hour', minutes: 300, usedPercent: 95, resetsAt: future })
    expect(
      limitHold(claudeLimits([{ id: 'five_hour', minutes: 300, usedPercent: 95, resetsAt: NOW }]), NOW)
    ).toBeUndefined()
    expect(
      limitHold(claudeLimits([{ id: 'five_hour', minutes: 300, usedPercent: 95, resetsAt: NOW - 1000 }]), NOW)
    ).toBeUndefined()
  })

  it('never holds for another agent', () => {
    const future = NOW + HOUR
    const codex: AgentLimits = {
      agent: 'codex',
      at: NOW - 1000,
      stale: false,
      windows: [{ id: 'five_hour', minutes: 300, usedPercent: 99, resetsAt: future }]
    }
    expect(limitHold(codex, NOW)).toBeUndefined()
    expect(
      limitHold(claudeLimits([{ id: 'five_hour', minutes: 300, usedPercent: 95, resetsAt: future }]), NOW, 'codex')
    ).toBeUndefined()
    expect(
      limitHold(claudeLimits([{ id: 'five_hour', minutes: 300, usedPercent: 95, resetsAt: future }]), NOW, 'gemini')
    ).toBeUndefined()
  })

  it('returns the window that resets later when both windows hold', () => {
    const soon = NOW + 2 * HOUR
    const later = NOW + 4 * DAY
    expect(
      limitHold(
        claudeLimits([
          { id: 'five_hour', minutes: 300, usedPercent: 85, resetsAt: soon },
          { id: 'seven_day', minutes: 10_080, usedPercent: 92, resetsAt: later }
        ]),
        NOW
      )
    ).toEqual({ window: 'seven_day', minutes: 10_080, usedPercent: 92, resetsAt: later })

    expect(
      limitHold(
        claudeLimits([
          { id: 'five_hour', minutes: 300, usedPercent: 88, resetsAt: NOW + 4 * HOUR },
          { id: 'seven_day', minutes: 10_080, usedPercent: 95, resetsAt: NOW + HOUR }
        ]),
        NOW
      )
    ).toEqual({ window: 'five_hour', minutes: 300, usedPercent: 88, resetsAt: NOW + 4 * HOUR })
  })
})

describe('cost.brake setting', () => {
  it('defaults to true even for stored settings without it, and respects false', () => {
    expect(DEFAULT_COST.brake).toBe(true)
    expect(normalizeCost({}).brake).toBe(true)
    expect(normalizeCost(undefined).brake).toBe(true)
    expect(normalizeCost({ brake: false }).brake).toBe(false)
    expect(normalizeCost({ brake: true }).brake).toBe(true)
  })
})

describe('nextToStart with holds', () => {
  it('skips held waiting items so later unheld items still start', () => {
    const items: QueueItem[] = [
      { id: 'a', label: 'a', status: 'waiting', hold: { window: 'five_hour', minutes: 300, usedPercent: 85 } },
      { id: 'b', label: 'b', status: 'waiting' },
      { id: 'c', label: 'c', status: 'waiting' }
    ]
    expect(nextToStart(items, 1)).toEqual(['b'])
    expect(nextToStart(items, 2)).toEqual(['b', 'c'])
  })
})

describe('main limit-brake reader', () => {
  let root = ''

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-brake-'))
    state.dataDir = root
    state.throwDir = false
    state.brake = true
  })

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  const writeClaude = (used: number, resetsAtMs: number) => {
    const dir = path.join(root, 'limits')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'claude.json'),
      JSON.stringify({
        at: NOW - 10_000,
        rate_limits: { five_hour: { used_percentage: used, resets_at: Math.round(resetsAtMs / 1000) } }
      })
    )
  }

  it('reads claude.json through readPlanLimits and respects cost.brake', () => {
    const resetsAt = NOW + 2 * HOUR
    writeClaude(84, resetsAt)
    expect(claudeHold('claude', NOW)).toEqual({
      window: 'five_hour',
      minutes: 300,
      usedPercent: 84,
      resetsAt
    })
    expect(claudeHold('codex', NOW)).toBeUndefined()
    state.brake = false
    expect(claudeHold('claude', NOW)).toBeUndefined()
  })

  it('never holds and never throws when reading fails', () => {
    state.throwDir = true
    expect(claudeHold('claude', NOW)).toBeUndefined()
    state.throwDir = false
    const dir = path.join(root, 'limits')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'claude.json'), '{ broken')
    expect(claudeHold('claude', NOW)).toBeUndefined()
  })

  it('notifies listeners when plan limits are read for the title bar or settings change', () => {
    const hits = vi.fn<() => void>()
    const off = onBrakeTrigger(hits)
    readAppPlanLimits([])
    expect(hits).toHaveBeenCalledTimes(1)
    for (const listener of state.settingsListeners) listener()
    expect(hits).toHaveBeenCalledTimes(2)
    off()
    readAppPlanLimits([])
    expect(hits).toHaveBeenCalledTimes(2)
  })
})
