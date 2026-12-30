/*
 * Verifies retry-loop detection for repeated failing shell commands and reset on success.
 */
import { describe, expect, it } from 'vitest'
import { detectRetryLoop } from '../src/shared/retry-loop'

describe('detectRetryLoop', () => {
  it('triggers when the same command fails three times in a window and resets on success', () => {
    const loop = detectRetryLoop([
      { command: 'npm   test', exitCode: 1, at: '2026-12-30T10:00:00Z' },
      { command: 'npm test', exitCode: 1, at: '2026-12-30T10:01:00Z' },
      { command: 'npm test', exitCode: 2, at: '2026-12-30T10:02:00Z' }
    ])
    expect(loop).toEqual({
      triggered: true,
      normalisedCommand: 'npm test',
      failureCount: 3,
      lastExitCode: 2,
      lastAt: '2026-12-30T10:02:00Z'
    })

    const recovered = detectRetryLoop([
      { command: 'npm test', exitCode: 1, at: '2026-12-30T10:00:00Z' },
      { command: 'npm test', exitCode: 1, at: '2026-12-30T10:01:00Z' },
      { command: 'npm test', exitCode: 0, at: '2026-12-30T10:02:00Z' },
      { command: 'npm test', exitCode: 1, at: '2026-12-30T10:03:00Z' }
    ])
    expect(recovered).toEqual({ triggered: false })
  })
})
