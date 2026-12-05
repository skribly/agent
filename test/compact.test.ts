/*
 * When the session bar offers to compact: the threshold steps of Settings → Agents and the idle, size and agent checks.
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_COMPACT_AT,
  autoCompactDue,
  normalizeCompactAt,
  offerCompact,
  overCompactThreshold
} from '../src/shared/compact'

const base = { tokens: 180_000, status: 'idle' as const, threshold: 150_000, agent: 'claude' }

describe('compact offer', () => {
  it('keeps only the fixed steps', () => {
    expect(normalizeCompactAt(0)).toBe(0)
    expect(normalizeCompactAt(200_000)).toBe(200_000)
    expect(normalizeCompactAt(123)).toBe(DEFAULT_COMPACT_AT)
    expect(normalizeCompactAt('150000')).toBe(DEFAULT_COMPACT_AT)
    expect(normalizeCompactAt(undefined)).toBe(DEFAULT_COMPACT_AT)
  })

  it('offers on a large idle Claude Code session', () => {
    expect(offerCompact(base)).toBe(true)
    expect(offerCompact({ ...base, status: 'done' })).toBe(true)
    expect(offerCompact({ ...base, tokens: 150_000 })).toBe(true)
  })

  it('stays quiet while the agent works, starts or asks, below the threshold or when off', () => {
    for (const status of ['working', 'blocked', 'starting', 'exited'] as const)
      expect(offerCompact({ ...base, status })).toBe(false)
    expect(offerCompact({ ...base, tokens: 149_999 })).toBe(false)
    expect(offerCompact({ ...base, tokens: undefined })).toBe(false)
    expect(offerCompact({ ...base, threshold: 0 })).toBe(false)
  })

  it('needs an agent that knows /compact', () => {
    expect(offerCompact({ ...base, agent: 'codex' })).toBe(false)
    expect(offerCompact({ ...base, agent: 'codex', commands: [{ name: 'compact', source: 'builtin' }] })).toBe(true)
  })

  it('treats a known window as large at 80%, and never when the threshold is off', () => {
    expect(overCompactThreshold(80_000, 150_000, 100_000)).toBe(true)
    expect(overCompactThreshold(79_000, 150_000, 100_000)).toBe(false)
    expect(overCompactThreshold(80_000, 0, 100_000)).toBe(false)
    expect(offerCompact({ ...base, tokens: 80_000, window: 100_000 })).toBe(true)
    expect(offerCompact({ ...base, tokens: 79_000, window: 100_000 })).toBe(false)
    expect(offerCompact({ ...base, tokens: 80_000, window: 100_000, threshold: 0 })).toBe(false)
    expect(
      autoCompactDue({
        enabled: true,
        threshold: 150_000,
        tokens: 80_000,
        window: 100_000,
        previous: 'working',
        status: 'done',
        agent: 'claude',
        sent: false
      })
    ).toBe(true)
    expect(
      autoCompactDue({
        enabled: true,
        threshold: 150_000,
        tokens: 79_000,
        window: 100_000,
        previous: 'working',
        status: 'done',
        agent: 'claude',
        sent: false
      })
    ).toBe(false)
  })
})
