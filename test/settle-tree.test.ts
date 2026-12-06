/*
 * Tests which worktree a settled session's settle command runs in: only a linked worktree that holds the session's
 * folder, the deepest one when worktrees nest, and never the main checkout.
 */
import { describe, expect, it } from 'vitest'
import { settleTree } from '../src/shared/project-actions'

const trees = [
  { path: '/repo', main: true },
  { path: '/wt/pool-1' },
  { path: '/wt/pool-1/nested' },
  { path: '/wt/pool-2/' }
]

describe('settleTree', () => {
  it('finds the linked worktree that holds the folder', () => {
    expect(settleTree(trees, '/wt/pool-1')).toBe('/wt/pool-1')
    expect(settleTree(trees, '/wt/pool-1/src/app')).toBe('/wt/pool-1')
    expect(settleTree(trees, '/wt/pool-1/nested/x')).toBe('/wt/pool-1/nested')
    expect(settleTree(trees, '/wt/pool-2/a')).toBe('/wt/pool-2/')
  })
  it('never picks the main checkout, a sibling prefix or an empty folder', () => {
    expect(settleTree(trees, '/repo')).toBeUndefined()
    expect(settleTree(trees, '/repo/src')).toBeUndefined()
    expect(settleTree(trees, '/wt/pool-10')).toBeUndefined()
    expect(settleTree(trees, '')).toBeUndefined()
    expect(settleTree([], '/wt/pool-1')).toBeUndefined()
  })
})
