/*
 * Evaluates verification gate checks (typecheck, lint, tests, headers) run at
 * the end of an agent task and decides whether the task can finish or must retry.
 */

export interface VerificationCheckRun {
  name: string
  required: boolean
  exitCode: number
  durationMs: number
  summary?: string
}

export interface VerificationGateReport {
  passed: boolean
  failedRequired: string[]
  failedOptional: string[]
  totalDurationMs: number
  nextAction: 'complete' | 'fix_and_retry'
}

export function evaluateVerificationGate(checks: readonly VerificationCheckRun[]): VerificationGateReport {
  const failedRequired: string[] = []
  const failedOptional: string[] = []
  let totalDurationMs = 0

  for (const check of checks) {
    totalDurationMs += Math.max(0, Math.round(check.durationMs))
    if (check.exitCode === 0) continue
    if (check.required) failedRequired.push(check.name)
    else failedOptional.push(check.name)
  }

  const passed = failedRequired.length === 0
  return {
    passed,
    failedRequired,
    failedOptional,
    totalDurationMs,
    nextAction: passed ? 'complete' : 'fix_and_retry'
  }
}
