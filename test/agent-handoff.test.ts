/*
 * Verifies multi-agent handoff packet creation, owned-path scope violation
 * checks, and Markdown brief formatting.
 */

import { describe, expect, it } from 'vitest'
import {
  checkHandoffScopeViolations,
  createAgentHandoff,
  formatHandoffBriefMarkdown
} from '../src/shared/agent-handoff'

describe('agent-handoff', () => {
  it('creates a bounded handoff packet and flags out-of-scope file edits', () => {
    const packet = createAgentHandoff({
      handoffId: 'h-1',
      fromAgent: 'coordinator',
      toAgent: 'worker-api',
      taskKey: 'TRK-88',
      goal: 'Add Ops error deduplication',
      ownedPaths: ['src/modules/issues'],
      readOnlyPaths: ['src/api/module.ts'],
      doneCriteria: ['tsc passes', 'unit tests pass']
    })

    const violations = checkHandoffScopeViolations(packet, {
      handoffId: 'h-1',
      agent: 'worker-api',
      status: 'completed',
      summary: 'Done',
      modifiedPaths: ['src/modules/issues/ops-errors.ts', 'src/app.ts'],
      verificationPassed: true
    })

    expect(violations).toEqual(['src/app.ts'])
    const md = formatHandoffBriefMarkdown(packet)
    expect(md).toContain('## Handoff h-1 (coordinator -> worker-api)')
    expect(md).toContain('Task: TRK-88')
    expect(md).toContain('- unit tests pass')
  })
})
