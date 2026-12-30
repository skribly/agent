/*
 * Detects repeated failing shell commands inside an agent session so the harness can offer to stop
 * a retry loop before burning context and quota. Pure function shared between main and renderer.
 */

export interface CommandRunRecord {
  command: string
  exitCode: number
  at: string
}

export type RetryLoopStatus =
  | { triggered: false }
  | {
      triggered: true
      normalisedCommand: string
      failureCount: number
      lastExitCode: number
      lastAt: string
    }

export function normaliseShellCommand(command: string): string {
  return command
    .replaceAll(/\s+/gu, ' ')
    .replaceAll(/--port=\d+/gu, '--port=<n>')
    .trim()
}

export function detectRetryLoop(
  runs: readonly CommandRunRecord[],
  options: { threshold?: number; windowSize?: number } = {}
): RetryLoopStatus {
  const threshold = options.threshold ?? 3
  const windowSize = options.windowSize ?? 6
  const recent = runs.slice(-windowSize)
  const counts = new Map<string, { count: number; lastExitCode: number; lastAt: string }>()

  for (const run of recent) {
    const norm = normaliseShellCommand(run.command)
    if (norm.length === 0) continue
    if (run.exitCode === 0) {
      counts.delete(norm)
      continue
    }
    const prev = counts.get(norm)
    const next = {
      count: (prev?.count ?? 0) + 1,
      lastExitCode: run.exitCode,
      lastAt: run.at
    }
    counts.set(norm, next)
    if (next.count >= threshold) {
      return {
        triggered: true,
        normalisedCommand: norm,
        failureCount: next.count,
        lastExitCode: next.lastExitCode,
        lastAt: next.lastAt
      }
    }
  }

  return { triggered: false }
}
