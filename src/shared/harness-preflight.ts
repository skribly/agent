/*
 * Runs a unified pre-flight harness check before starting an agent session or
 * multi-agent batch: verifies folder presence, concurrency limits, budget cap,
 * and shared-folder write overlap with active sessions.
 */

export interface ActiveHarnessSession {
  id: string
  folder: string
  touchedFiles: readonly string[]
}

export interface PreflightRequest {
  folder: string
  folderExists: boolean
  plannedFiles?: readonly string[]
  estimatedCostUsd?: number
  budgetCapUsd?: number
  maxConcurrentSessions?: number
  activeSessions: readonly ActiveHarnessSession[]
}

export interface PreflightIssue {
  code: 'folder_missing' | 'concurrency_limit' | 'budget_exceeded' | 'shared_folder_conflict'
  severity: 'block' | 'warn'
  detail: string
}

export interface PreflightVerdict {
  allowed: boolean
  issues: PreflightIssue[]
}

export function runHarnessPreflight(request: PreflightRequest): PreflightVerdict {
  const issues: PreflightIssue[] = []
  const maxConcurrent = Math.max(1, request.maxConcurrentSessions ?? 4)

  if (!request.folderExists) {
    issues.push({
      code: 'folder_missing',
      severity: 'block',
      detail: request.folder
    })
  }

  if (request.activeSessions.length >= maxConcurrent) {
    issues.push({
      code: 'concurrency_limit',
      severity: 'block',
      detail: `${request.activeSessions.length}/${maxConcurrent} active sessions`
    })
  }

  if (
    request.estimatedCostUsd !== undefined &&
    request.budgetCapUsd !== undefined &&
    request.estimatedCostUsd > request.budgetCapUsd
  ) {
    issues.push({
      code: 'budget_exceeded',
      severity: 'warn',
      detail: `$${request.estimatedCostUsd.toFixed(4)} > $${request.budgetCapUsd.toFixed(4)}`
    })
  }

  const planned = new Set((request.plannedFiles ?? []).map((f) => f.trim()).filter(Boolean))
  if (planned.size > 0) {
    const overlapping: string[] = []
    for (const active of request.activeSessions) {
      if (active.folder !== request.folder) continue
      for (const file of active.touchedFiles) {
        if (planned.has(file.trim()) && !overlapping.includes(file.trim())) {
          overlapping.push(file.trim())
        }
      }
    }
    if (overlapping.length > 0) {
      issues.push({
        code: 'shared_folder_conflict',
        severity: 'warn',
        detail: overlapping.toSorted((a, b) => a.localeCompare(b)).join(', ')
      })
    }
  }

  const blocked = issues.some((issue) => issue.severity === 'block')
  return {
    allowed: !blocked,
    issues
  }
}
