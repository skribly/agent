/*
 * Tests for finding the session the command palette acts on (src/shared/palette-session.ts).
 */
import { describe, expect, it } from 'vitest'
import { paletteSession, type PaletteNode } from '../src/shared/palette-session'

const leaf = (id: string): PaletteNode => ({ type: 'leaf', pane: { type: 'term', id } })
const known = new Set(['a', 'b'])

describe('paletteSession', () => {
  it('returns the focused pane of the active tab', () => {
    const layout = {
      tabs: [
        { id: 't', workspace: 'w', focused: 'b', root: { type: 'split' as const, children: [leaf('a'), leaf('b')] } }
      ],
      active: { w: 't' },
      workspace: 'w'
    }
    expect(paletteSession(layout, known)).toBe('b')
  })

  it('returns the only pane when nothing is focused', () => {
    const layout = { tabs: [{ id: 't', workspace: 'w', root: leaf('a') }], active: { w: 't' }, workspace: 'w' }
    expect(paletteSession(layout, known)).toBe('a')
  })

  it('returns nothing when several panes are open and none is focused', () => {
    const layout = {
      tabs: [{ id: 't', workspace: 'w', root: { type: 'split' as const, children: [leaf('a'), leaf('b')] } }],
      active: { w: 't' },
      workspace: 'w'
    }
    expect(paletteSession(layout, known)).toBeUndefined()
  })

  it('returns nothing for a pane that no longer exists, or without a workspace', () => {
    const layout = { tabs: [{ id: 't', workspace: 'w', root: leaf('gone') }], active: { w: 't' }, workspace: 'w' }
    expect(paletteSession(layout, known)).toBeUndefined()
    expect(paletteSession({ ...layout, workspace: undefined }, known)).toBeUndefined()
  })
})
