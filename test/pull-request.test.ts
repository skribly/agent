/*
 * Tests of the GitHub pull request helpers: a well-formed list and detail are read, malformed rows are dropped, and
 * status checks are counted as passing, failing or pending.
 */
import { describe, expect, it } from 'vitest'
import {
  applyPrView,
  buildPrStacks,
  BUILTIN_PR_VIEWS,
  mergeFlag,
  parsePrDetail,
  parsePrList,
  reviewFlag,
  summarizeChecks
} from '../src/shared/pull-request'

const item = {
  number: 12,
  title: 'Show the queue in chat',
  state: 'OPEN',
  isDraft: false,
  author: { login: 'ada' },
  headRefName: 'feat/chat-queue',
  baseRefName: 'develop',
  url: 'https://github.com/skribly/agent/pull/12',
  updatedAt: '2026-11-28T10:00:00Z',
  reviewDecision: 'REVIEW_REQUIRED',
  statusCheckRollup: [
    { name: 'check', state: 'SUCCESS' },
    { name: 'lint', state: 'FAILURE' },
    { name: 'build', state: 'PENDING' }
  ]
}

describe('pull request helpers', () => {
  it('reads a list and drops a malformed row', () => {
    const list = parsePrList([item, { title: 'no number' }, null])
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      number: 12,
      title: 'Show the queue in chat',
      state: 'open',
      author: 'ada',
      headRefName: 'feat/chat-queue',
      baseRefName: 'develop',
      reviewDecision: 'REVIEW_REQUIRED',
      checks: { passing: 1, failing: 1, pending: 1, total: 3 },
      autoMerge: false
    })
    expect(parsePrList({})).toEqual([])
  })

  it('reads a detail with a body and files', () => {
    const detail = parsePrDetail({
      ...item,
      body: 'Wait in a queue.',
      additions: 40,
      deletions: 2,
      files: [
        { path: 'src/chat.ts', additions: 40, deletions: 1 },
        { path: 'test/chat.test.ts', additions: 0, deletions: 1 }
      ],
      mergeable: 'MERGEABLE'
    })
    expect(detail?.body).toBe('Wait in a queue.')
    expect(detail?.additions).toBe(40)
    expect(detail?.deletions).toBe(2)
    expect(detail?.files).toEqual([
      { path: 'src/chat.ts', additions: 40, deletions: 1 },
      { path: 'test/chat.test.ts', additions: 0, deletions: 1 }
    ])
    expect(detail?.mergeable).toBe('MERGEABLE')
  })

  it('ignores a check entry with no state and treats completed+success as passing', () => {
    expect(summarizeChecks([{ name: 'x' }, { state: 'COMPLETED', conclusion: 'SUCCESS' }])).toEqual({
      passing: 1,
      failing: 0,
      pending: 0,
      total: 1
    })
  })

  it('reads auto-merge from autoMergeRequest', () => {
    const on = parsePrList([{ ...item, autoMergeRequest: { mergeMethod: 'SQUASH' } }])
    expect(on[0].autoMerge).toBe(true)
    expect(parsePrList([{ ...item, autoMergeRequest: null }])[0].autoMerge).toBe(false)
  })

  it('maps a review and a merge to the gh flags', () => {
    expect(reviewFlag('approve')).toBe('--approve')
    expect(reviewFlag('request-changes')).toBe('--request-changes')
    expect(reviewFlag('comment')).toBe('--comment')
    expect(mergeFlag('merge')).toBe('--merge')
    expect(mergeFlag('squash')).toBe('--squash')
    expect(mergeFlag('rebase')).toBe('--rebase')
  })

  it('applies a saved view to the open and merged lists', () => {
    const [row] = parsePrList([item])
    const ok = { ...row, checks: { passing: 1, failing: 0, pending: 0, total: 1 } }
    const draft = { ...ok, number: 13, isDraft: true, title: 'Draft' }
    const mine = { ...ok, number: 14, author: 'ada', title: 'Mine' }
    const failing = {
      ...ok,
      number: 15,
      title: 'Failing',
      checks: { passing: 0, failing: 1, pending: 0, total: 1 },
      reviewDecision: undefined
    }
    const auto = { ...ok, number: 16, autoMerge: true, title: 'Auto' }
    const done = { ...ok, number: 20, state: 'merged' as const, title: 'Done', reviewDecision: undefined }
    const open = [ok, draft, mine, failing, auto]
    const waiting = BUILTIN_PR_VIEWS.find((v) => v.id === 'waiting')
    const drafts = BUILTIN_PR_VIEWS.find((v) => v.id === 'drafts')
    const mineView = BUILTIN_PR_VIEWS.find((v) => v.id === 'mine')
    const failView = BUILTIN_PR_VIEWS.find((v) => v.id === 'failing')
    const autoView = BUILTIN_PR_VIEWS.find((v) => v.id === 'auto-merge')
    const mergedView = BUILTIN_PR_VIEWS.find((v) => v.id === 'merged')
    expect(waiting && applyPrView(open, [done], waiting).map((p) => p.number)).toEqual([12, 13, 14, 16])
    expect(drafts && applyPrView(open, [done], drafts).map((p) => p.number)).toEqual([13])
    expect(mineView && applyPrView(open, [done], mineView, 'Ada').map((p) => p.number)).toEqual([12, 13, 14, 15, 16])
    expect(mineView && applyPrView(open, [done], mineView, 'other')).toEqual([])
    expect(failView && applyPrView(open, [done], failView).map((p) => p.number)).toEqual([15])
    expect(autoView && applyPrView(open, [done], autoView).map((p) => p.number)).toEqual([16])
    expect(mergedView && applyPrView(open, [done], mergedView).map((p) => p.number)).toEqual([20])
  })

  it('builds a linear stack and a stacked view from base and head names', () => {
    const [row] = parsePrList([item])
    const ok = { ...row, checks: { passing: 1, failing: 0, pending: 0, total: 1 }, reviewDecision: undefined }
    const base = { ...ok, number: 1, title: 'Base', headRefName: 'feat/base', baseRefName: 'develop' }
    const mid = { ...ok, number: 2, title: 'Mid', headRefName: 'feat/mid', baseRefName: 'feat/base' }
    const top = { ...ok, number: 3, title: 'Top', headRefName: 'feat/top', baseRefName: 'feat/mid' }
    const other = { ...ok, number: 9, title: 'Other', headRefName: 'feat/other', baseRefName: 'develop' }
    const stacks = buildPrStacks([top, other, base, mid])
    expect(stacks).toHaveLength(1)
    expect(stacks[0].items.map((p) => p.number)).toEqual([1, 2, 3])
    const stacked = BUILTIN_PR_VIEWS.find((v) => v.id === 'stacked')
    expect(stacked && applyPrView([base, mid, top, other], [], stacked).map((p) => p.number)).toEqual([1, 2, 3])
  })
})
