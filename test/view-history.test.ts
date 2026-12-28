/*
 * Tests back and forward between views: a visit records the view left and clears forward, back and forward move one
 * step and keep the other direction, and the history keeps at most its limit.
 */
import { describe, expect, it } from 'vitest'
import {
  MAX_VIEW_HISTORY,
  stepViewBack,
  stepViewForward,
  visitView,
  type ViewHistory
} from '../src/shared/view-history'

describe('view history', () => {
  it('records the view left and drops forward', () => {
    const h = visitView({ back: ['home'], forward: ['code'] }, 'agents', 'tasks')
    expect(h).toEqual({ back: ['home', 'agents'], forward: [] })
    expect(visitView(h, 'tasks', 'tasks')).toBe(h)
  })

  it('goes back and forward one view at a time', () => {
    let h: ViewHistory = visitView({ back: [], forward: [] }, 'home', 'agents')
    h = visitView(h, 'agents', 'code')
    const back = stepViewBack(h, 'code')
    expect(back.view).toBe('agents')
    expect(back.history).toEqual({ back: ['home'], forward: ['code'] })
    const again = stepViewBack(back.history, 'agents')
    expect(again.view).toBe('home')
    const forward = stepViewForward(again.history, 'home')
    expect(forward.view).toBe('agents')
    expect(forward.history).toEqual({ back: ['home'], forward: ['code'] })
    expect(stepViewBack({ back: [], forward: [] }, 'home').view).toBeUndefined()
    expect(stepViewForward({ back: [], forward: [] }, 'home').view).toBeUndefined()
  })

  it('keeps at most the limit', () => {
    let h = { back: [] as string[], forward: [] as string[] }
    for (let i = 0; i < MAX_VIEW_HISTORY + 5; i++) h = visitView(h, 'v' + i, 'v' + (i + 1))
    expect(h.back).toHaveLength(MAX_VIEW_HISTORY)
    expect(h.back[0]).toBe('v5')
  })
})
