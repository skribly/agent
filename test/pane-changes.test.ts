/*
 * Tests the list of the change preview beside a pane: numstat parsing (renames, binary files), the join with git status,
 * the order and the limit.
 */

import { describe, expect, it } from 'vitest'
import { PANE_CHANGE_LIMIT, paneChanges, parseNumstat } from '../src/shared/pane-changes'
import type { GitFile } from '../src/shared/types'

const file = (path: string, kind: GitFile['kind'] = 'modified'): GitFile => ({
  path,
  index: ' ',
  worktree: 'M',
  staged: false,
  kind
})

describe('parseNumstat', () => {
  it('reads counts, binary files and renames', () => {
    const map = parseNumstat(
      '3\t1\tsrc/a.ts\n-\t-\timg/logo.png\n2\t0\tsrc/{old.ts => new.ts}\n1\t1\told.md => new.md\n'
    )
    expect(map.get('src/a.ts')).toEqual({ added: 3, deleted: 1 })
    expect(map.get('img/logo.png')).toEqual({ added: 0, deleted: 0, binary: true })
    expect(map.get('src/new.ts')).toEqual({ added: 2, deleted: 0 })
    expect(map.get('new.md')).toEqual({ added: 1, deleted: 1 })
  })
})

describe('paneChanges', () => {
  it('puts the largest change first and keeps untracked files with zero counts', () => {
    const r = paneChanges(
      'feat/x',
      [file('a.ts'), file('b.ts'), file('new.ts', 'untracked')],
      '1\t0\ta.ts\n9\t4\tb.ts\n'
    )
    expect(r.branch).toBe('feat/x')
    expect(r.files.map((f) => f.path)).toEqual(['b.ts', 'a.ts', 'new.ts'])
    expect(r.files[2]).toMatchObject({ added: 0, deleted: 0, kind: 'untracked' })
  })

  it('lists a file once and caps the list', () => {
    const many = Array.from({ length: PANE_CHANGE_LIMIT + 5 }, (_, i) => file(`f${i}.ts`))
    const r = paneChanges('b', [...many, file('f0.ts')], '')
    expect(r.files).toHaveLength(PANE_CHANGE_LIMIT)
    expect(r.more).toBe(5)
  })
})
