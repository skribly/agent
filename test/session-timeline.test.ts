/*
 * Verifies chronological ordering, filtering, and kind summaries for the unified
 * session timeline builder across prompts, file changes, approvals, and commits.
 */

import { describe, expect, it } from 'vitest'
import { buildSessionTimeline, summariseTimelineCounts } from '../src/shared/session-timeline'

describe('session-timeline', () => {
  it('merges prompts, approvals, files, and commits in chronological order with elapsed time', () => {
    const events = buildSessionTimeline({
      prompts: [{ id: 'p1', at: 1000, text: 'Add retry loop detection', model: 'claude-sonnet' }],
      approvals: [{ id: 'a1', at: 1500, tool: 'bash', decision: 'approved', detail: 'npm test' }],
      files: [{ id: 'f1', at: 2000, path: 'src/retry.ts', action: 'added', additions: 42, deletions: 0 }],
      commits: [{ id: 'c1', at: 3500, hash: 'abcdef123456', subject: 'feat: detect retry loops', filesChanged: 2 }]
    })

    expect(events.map((e) => e.kind)).toEqual(['prompt', 'approval', 'file', 'commit'])
    expect(events.map((e) => e.elapsedMs)).toEqual([0, 500, 1000, 2500])
    expect(events[3].title).toBe('abcdef1 feat: detect retry loops')
    expect(summariseTimelineCounts(events)).toEqual({
      prompt: 1,
      file: 1,
      approval: 1,
      commit: 1
    })
  })

  it('filters timeline events by kind, time window, and search query', () => {
    const events = buildSessionTimeline(
      {
        prompts: [{ id: 'p1', at: 1000, text: 'Refactor router' }],
        files: [
          { id: 'f1', at: 1200, path: 'src/router.ts', action: 'modified' },
          { id: 'f2', at: 2500, path: 'src/other.ts', action: 'modified' }
        ]
      },
      { kinds: ['file'], since: 1100, until: 2000, query: 'router' }
    )

    expect(events).toHaveLength(1)
    expect(events[0].title).toBe('src/router.ts')
  })
})
