/*
 * Verifies parallel session file-conflict detection across shared folders and separate worktrees.
 */
import { describe, expect, it } from 'vitest'
import { detectParallelFileConflicts } from '../src/shared/parallel-conflicts'

describe('detectParallelFileConflicts', () => {
  it('flags files modified by two or more parallel sessions in the same folder', () => {
    const conflicts = detectParallelFileConflicts([
      {
        sessionId: 's1',
        title: 'Fix auth',
        agent: 'claude',
        rootPath: '/repo/app/',
        modifiedFiles: ['src/auth.ts', 'src/index.ts']
      },
      {
        sessionId: 's2',
        title: 'Add metrics',
        agent: 'codex',
        rootPath: '/repo/app',
        modifiedFiles: ['src/index.ts', 'src/metrics.ts']
      },
      {
        sessionId: 's3',
        title: 'Isolated worktree',
        agent: 'gemini',
        rootPath: '/repo/.wt/feature',
        modifiedFiles: ['src/index.ts']
      }
    ])

    expect(conflicts).toHaveLength(1)
    expect(conflicts[0]).toMatchObject({
      rootPath: '/repo/app',
      filePath: 'src/index.ts',
      sessions: [
        { sessionId: 's1', agent: 'claude' },
        { sessionId: 's2', agent: 'codex' }
      ]
    })
  })
})
