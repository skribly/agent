/*
 * Verifies the agent verification gate decision across required and optional
 * typecheck, lint, and unit-test runs.
 */

import { describe, expect, it } from 'vitest'
import { evaluateVerificationGate } from '../src/shared/verification-gate'

describe('verification-gate', () => {
  it('completes when all required checks pass even if an optional check fails', () => {
    const report = evaluateVerificationGate([
      { name: 'typecheck', required: true, exitCode: 0, durationMs: 1200 },
      { name: 'lint', required: true, exitCode: 0, durationMs: 300 },
      { name: 'docs-check', required: false, exitCode: 1, durationMs: 150 }
    ])

    expect(report.passed).toBe(true)
    expect(report.nextAction).toBe('complete')
    expect(report.failedOptional).toEqual(['docs-check'])
    expect(report.totalDurationMs).toBe(1650)
  })

  it('requests fix_and_retry whenever any required check fails', () => {
    const report = evaluateVerificationGate([
      { name: 'typecheck', required: true, exitCode: 2, durationMs: 800 },
      { name: 'tests', required: true, exitCode: 1, durationMs: 400 }
    ])

    expect(report.passed).toBe(false)
    expect(report.nextAction).toBe('fix_and_retry')
    expect(report.failedRequired).toEqual(['typecheck', 'tests'])
  })
})
