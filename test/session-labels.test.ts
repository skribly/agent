/*
 * Verifies session label normalisation, toggling, counting, and all/any
 * filtering behaviour across session collections.
 */

import { describe, expect, it } from 'vitest'
import {
  countSessionLabels,
  filterSessionsByLabels,
  normaliseLabel,
  toggleSessionLabel
} from '../src/shared/session-labels'

describe('session-labels', () => {
  it('normalises and toggles labels without duplicates', () => {
    expect(normaliseLabel('  Bug Fix! ')).toBe('bug-fix')
    const added = toggleSessionLabel(['infra'], 'Bug Fix')
    expect(added).toEqual(['bug-fix', 'infra'])
    expect(toggleSessionLabel(added, 'INFRA')).toEqual(['bug-fix'])
  })

  it('filters sessions by all or any labels and counts usage', () => {
    const sessions = [
      { id: 's1', labels: ['bug', 'urgent'] },
      { id: 's2', labels: ['bug'] },
      { id: 's3', labels: ['docs'] }
    ]

    expect(filterSessionsByLabels(sessions, ['bug', 'urgent'], 'all').map((s) => s.id)).toEqual(['s1'])
    expect(filterSessionsByLabels(sessions, ['urgent', 'docs'], 'any').map((s) => s.id)).toEqual(['s1', 's3'])
    expect(countSessionLabels(sessions)).toEqual({ bug: 2, urgent: 1, docs: 1 })
  })
})
