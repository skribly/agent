/*
 * Verifies detection and bilingual formatting of inline model and reasoning-effort
 * switch markers across ordered session turns.
 */

import { describe, expect, it } from 'vitest'
import { detectModelSwitchMarkers, formatModelSwitchMarker } from '../src/shared/model-switch-marker'

describe('model-switch-marker', () => {
  it('emits markers only when model or effort changes between turns', () => {
    const markers = detectModelSwitchMarkers([
      { turnId: 't1', index: 0, at: 100, model: 'claude-sonnet-4', effort: 'medium' },
      { turnId: 't2', index: 1, at: 200, model: 'claude-sonnet-4', effort: 'medium' },
      { turnId: 't3', index: 2, at: 300, model: 'claude-opus-4', effort: 'high' },
      { turnId: 't4', index: 3, at: 400, model: 'claude-opus-4', effort: 'low' }
    ])

    expect(markers).toHaveLength(2)
    expect(markers[0].beforeTurnId).toBe('t3')
    expect(markers[0].changed).toEqual(['model', 'effort'])
    expect(markers[1].beforeTurnId).toBe('t4')
    expect(markers[1].changed).toEqual(['effort'])

    expect(formatModelSwitchMarker(markers[0], 'en')).toBe(
      'Model: claude-sonnet-4 -> claude-opus-4 · Effort: medium -> high'
    )
    expect(formatModelSwitchMarker(markers[1], 'pl')).toBe('Wysilek: high -> low')
  })
})
