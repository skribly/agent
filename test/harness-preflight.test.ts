/*
 * Verifies unified harness pre-flight checks for missing folders, concurrency
 * limits, budget caps, and shared-folder file edit overlap.
 */

import { describe, expect, it } from 'vitest'
import { runHarnessPreflight } from '../src/shared/harness-preflight'

describe('harness-preflight', () => {
  it('blocks on missing folder or concurrency cap and warns on budget/file overlap', () => {
    const blocked = runHarnessPreflight({
      folder: '/repo/app',
      folderExists: false,
      maxConcurrentSessions: 1,
      activeSessions: [{ id: 's1', folder: '/repo/app', touchedFiles: ['src/a.ts'] }]
    })
    expect(blocked.allowed).toBe(false)
    expect(blocked.issues.map((i) => i.code)).toEqual(['folder_missing', 'concurrency_limit'])

    const warned = runHarnessPreflight({
      folder: '/repo/app',
      folderExists: true,
      plannedFiles: ['src/a.ts', 'src/b.ts'],
      estimatedCostUsd: 0.25,
      budgetCapUsd: 0.1,
      maxConcurrentSessions: 4,
      activeSessions: [{ id: 's1', folder: '/repo/app', touchedFiles: ['src/a.ts'] }]
    })
    expect(warned.allowed).toBe(true)
    expect(warned.issues.map((i) => i.code)).toEqual(['budget_exceeded', 'shared_folder_conflict'])
  })
})
