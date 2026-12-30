/*
 * Verifies hiding/unhiding sidebar navigation entries, protecting pinned entries,
 * and resolving wide-screen chat column widths.
 */

import { describe, expect, it } from 'vitest'
import { filterVisibleNavEntries, resolveChatColumnWidth, toggleHiddenNavEntry } from '../src/shared/nav-visibility'

describe('nav-visibility', () => {
  it('hides optional sidebar entries while keeping pinned entries visible', () => {
    const entries = [
      { id: 'chat', label: 'Chat', pinned: true },
      { id: 'browser', label: 'Browser' },
      { id: 'schedules', label: 'Schedules' }
    ]

    let hidden = toggleHiddenNavEntry([], 'browser', ['chat'])
    hidden = toggleHiddenNavEntry(hidden, 'chat', ['chat'])
    expect(hidden).toEqual(['browser'])
    expect(filterVisibleNavEntries(entries, hidden).map((e) => e.id)).toEqual(['chat', 'schedules'])

    hidden = toggleHiddenNavEntry(hidden, 'browser', ['chat'])
    expect(hidden).toEqual([])
  })

  it('resolves standard, wide, and full chat column widths', () => {
    expect(resolveChatColumnWidth('standard')).toBe(760)
    expect(resolveChatColumnWidth('wide')).toBe(1040)
    expect(resolveChatColumnWidth('full')).toBe('100%')
  })
})
