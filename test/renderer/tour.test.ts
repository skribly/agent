/*
 * Tests of the first-run tour's step timer with fake timers and a fake document: the tour does not advance while the
 * window is hidden (the light-app budget allows no work while hidden) and goes on from the same step, with the full
 * step time, once the window is visible again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/renderer/src/lib/api', () => ({ api: {}, on: () => () => undefined, isMac: false }))
vi.mock('../../src/renderer/src/store/app', () => ({ useApp: () => ({}) }))

const { TOUR, whileVisible } = await import('../../src/renderer/src/components/Tour')

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible'
  show(state: DocumentVisibilityState): void {
    this.visibilityState = state
    this.dispatchEvent(new Event('visibilitychange'))
  }
}

const STEP = 6200

function tour(doc: FakeDocument) {
  const state = { index: 0, stop: () => undefined as void }
  const arm = () => {
    state.stop = whileVisible(doc, STEP, () => {
      state.stop()
      state.index = Math.min(state.index + 1, TOUR.length - 1)
      arm()
    })
  }
  arm()
  return state
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('tour step timer', () => {
  it('advances one step every 6.2 s while the window is visible', () => {
    const t = tour(new FakeDocument())
    vi.advanceTimersByTime(STEP - 1)
    expect(t.index).toBe(0)
    vi.advanceTimersByTime(1)
    expect(t.index).toBe(1)
    vi.advanceTimersByTime(STEP)
    expect(t.index).toBe(2)
    t.stop()
  })

  it('pauses while hidden and goes on from the same step when visible again', () => {
    const doc = new FakeDocument()
    const t = tour(doc)
    vi.advanceTimersByTime(STEP)
    expect(t.index).toBe(1)
    vi.advanceTimersByTime(3000)
    doc.show('hidden')
    vi.advanceTimersByTime(10 * 60_000)
    expect(t.index).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    doc.show('visible')
    vi.advanceTimersByTime(STEP - 1)
    expect(t.index).toBe(1)
    vi.advanceTimersByTime(1)
    expect(t.index).toBe(2)
    t.stop()
  })

  it('does not start counting when the tour opens in a hidden window', () => {
    const doc = new FakeDocument()
    doc.visibilityState = 'hidden'
    const t = tour(doc)
    vi.advanceTimersByTime(60_000)
    expect(t.index).toBe(0)
    doc.show('visible')
    vi.advanceTimersByTime(STEP)
    expect(t.index).toBe(1)
    t.stop()
  })

  it('leaves no timer and no listener behind when stopped', () => {
    const doc = new FakeDocument()
    const t = tour(doc)
    t.stop()
    expect(vi.getTimerCount()).toBe(0)
    doc.show('hidden')
    doc.show('visible')
    expect(vi.getTimerCount()).toBe(0)
  })
})
