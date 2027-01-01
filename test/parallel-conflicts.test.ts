/*
 * Tests of the files two sessions change at the same time: overlapping turns, turns one after another, separate
 * worktrees and more than two sessions.
 */
import { describe, expect, it } from 'vitest'
import { sharedFiles } from '../src/shared/parallel-conflicts'

describe('sharedFiles', () => {
  it('names the shared files for both sessions and nobody else', () => {
    const found = sharedFiles([
      { id: 'a', start: 0, files: ['/p/z.ts', '/p/a.ts', '/p/a.ts'] },
      { id: 'b', start: 5, files: ['/p/a.ts', '/p/z.ts', '/p/own.ts'] },
      { id: 'other-worktree', start: 5, files: ['/p-wt/a.ts'] }
    ])
    expect([...found]).toEqual([
      ['a', { files: ['/p/a.ts', '/p/z.ts'], sessions: ['b'] }],
      ['b', { files: ['/p/a.ts', '/p/z.ts'], sessions: ['a'] }]
    ])
  })

  it('leaves out turns that ran one after another', () => {
    const first = { id: 'a', start: 0, end: 10, files: ['/p/a.ts'] }
    expect(sharedFiles([first, { id: 'b', start: 10, files: ['/p/a.ts'] }]).size).toBe(0)
    expect(sharedFiles([first, { id: 'b', start: 9, files: ['/p/a.ts'] }]).size).toBe(2)
  })

  it('names every other session, each only for what they share', () => {
    const found = sharedFiles([
      { id: 'a', start: 0, files: ['/p/a.ts', '/p/b.ts'] },
      { id: 'c', start: 0, files: ['/p/b.ts'] },
      { id: 'b', start: 0, files: ['/p/a.ts'] }
    ])
    expect(found.get('a')).toEqual({ files: ['/p/a.ts', '/p/b.ts'], sessions: ['b', 'c'] })
    expect(found.get('b')).toEqual({ files: ['/p/a.ts'], sessions: ['a'] })
  })
})
