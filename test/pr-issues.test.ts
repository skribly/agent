/*
 * Tests for the issues a pull request closes or mentions (src/shared/pr-issues.ts).
 */
import { describe, expect, it } from 'vitest'
import { linkedIssues } from '../src/shared/pr-issues'

const PR = 'https://github.com/skribly/agent/pull/7'

describe('linkedIssues', () => {
  it('marks an issue after a closing keyword as closed', () => {
    expect(linkedIssues('Fix login', 'Closes #12. Also see #15.', PR)).toEqual([
      { number: 12, closes: true, url: 'https://github.com/skribly/agent/issues/12' },
      { number: 15, closes: false, url: 'https://github.com/skribly/agent/issues/15' }
    ])
  })

  it('reads fixes, resolved and a colon', () => {
    expect(linkedIssues('', 'fixes #1, Resolved: #2', PR).map((i) => [i.number, i.closes])).toEqual([
      [1, true],
      [2, true]
    ])
  })

  it('reads issue addresses and other repositories', () => {
    expect(linkedIssues('', 'Fixes https://github.com/skribly/core/issues/3 and skribly/ui#4', PR)).toEqual([
      { repo: 'skribly/core', number: 3, closes: true, url: 'https://github.com/skribly/core/issues/3' },
      { repo: 'skribly/ui', number: 4, closes: false, url: 'https://github.com/skribly/ui/issues/4' }
    ])
  })

  it('lists an issue once, as closed when any mention closes it, and skips code', () => {
    expect(linkedIssues('', 'See #9. Closes #9. `#10` and ```\n#11\n```', PR)).toEqual([
      { number: 9, closes: true, url: 'https://github.com/skribly/agent/issues/9' }
    ])
  })

  it('finds nothing without references, and gives no link without a GitHub address', () => {
    expect(linkedIssues('Title', 'No issues here', PR)).toEqual([])
    expect(linkedIssues('', 'Closes #5', 'https://gitlab.com/a/b/-/merge_requests/1')).toEqual([
      { number: 5, closes: true }
    ])
  })
})
