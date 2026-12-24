/*
 * Tests for duplicating a tab of the browser view (src/shared/browser-tabs.ts).
 */
import { describe, expect, it } from 'vitest'
import { duplicateTab } from '../src/shared/browser-tabs'

const tab = (id: string, url = `https://${id}.example`) => ({ id, kind: 'preview', url, title: id })

describe('duplicateTab', () => {
  it('puts a copy with the new id right after the tab', () => {
    const tabs = [tab('a'), tab('b'), tab('c')]
    const { tabs: next, copy } = duplicateTab(tabs, 'b', 'b2')
    expect(next.map((t) => t.id)).toEqual(['a', 'b', 'b2', 'c'])
    expect(copy).toEqual({ id: 'b2', kind: 'preview', url: 'https://b.example', title: 'b' })
  })

  it('copies the last tab to the end', () => {
    const { tabs: next } = duplicateTab([tab('a'), tab('b')], 'b', 'x')
    expect(next.map((t) => t.id)).toEqual(['a', 'b', 'x'])
  })

  it('keeps the kind and the profile of the source tab', () => {
    const source = { id: 'a', kind: 'claude', url: 'https://claude.ai/chat', title: 'Claude' }
    expect(duplicateTab([source], 'a', 'z').copy).toMatchObject({ kind: 'claude', url: 'https://claude.ai/chat' })
  })

  it('changes nothing for an unknown tab or an id that is taken', () => {
    const tabs = [tab('a'), tab('b')]
    expect(duplicateTab(tabs, 'nope', 'x')).toEqual({ tabs })
    expect(duplicateTab(tabs, 'a', 'b')).toEqual({ tabs })
  })

  it('does not change the input list', () => {
    const tabs = [tab('a')]
    duplicateTab(tabs, 'a', 'b')
    expect(tabs).toHaveLength(1)
  })
})
