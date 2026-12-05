/*
 * Proves the Resources view's refresh budget with fake timers: reads repeat while the page is visible, stop at once
 * when it is hidden (no timer is left), start again with one read when it is shown, never overlap a slow read, and stop
 * for good when the view closes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { visiblePoll, type VisibilitySource } from '../src/renderer/src/lib/visible-poll'

class FakeDocument implements VisibilitySource {
  hidden = false
  private listeners = new Set<() => void>()
  addEventListener(_: 'visibilitychange', l: () => void) {
    this.listeners.add(l)
  }
  removeEventListener(_: 'visibilitychange', l: () => void) {
    this.listeners.delete(l)
  }
  set(hidden: boolean) {
    this.hidden = hidden
    for (const l of this.listeners) l()
  }
  get count() {
    return this.listeners.size
  }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('visiblePoll', () => {
  it('reads at once and then on every interval while visible', async () => {
    const doc = new FakeDocument()
    const read = vi.fn<() => void>()
    const stop = visiblePoll(read, 3000, doc)
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(9000)
    expect(read).toHaveBeenCalledTimes(4)
    stop()
  })

  it('leaves no timer and reads nothing while hidden, and reads at once when shown', async () => {
    const doc = new FakeDocument()
    const read = vi.fn<() => void>()
    const stop = visiblePoll(read, 3000, doc)
    await vi.advanceTimersByTimeAsync(0)
    doc.set(true)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(read).toHaveBeenCalledTimes(1)
    doc.set(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(3000)
    expect(read).toHaveBeenCalledTimes(3)
    stop()
  })

  it('does not start when the page is hidden from the beginning', async () => {
    const doc = new FakeDocument()
    doc.hidden = true
    const read = vi.fn<() => void>()
    const stop = visiblePoll(read, 3000, doc)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(read).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    stop()
  })

  it('waits for a slow read before planning the next one', async () => {
    const doc = new FakeDocument()
    let running = 0
    let most = 0
    const read = vi.fn<() => Promise<void>>(async () => {
      running++
      most = Math.max(most, running)
      await new Promise((r) => setTimeout(r, 5000))
      running--
    })
    const stop = visiblePoll(read, 1000, doc)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(most).toBe(1)
    expect(read).toHaveBeenCalledTimes(4)
    stop()
  })

  it('stops for good when the view closes, even with a read in flight', async () => {
    const doc = new FakeDocument()
    const read = vi.fn<() => Promise<unknown>>(() => new Promise((r) => setTimeout(r, 500)))
    const stop = visiblePoll(read, 1000, doc)
    stop()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(read).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    expect(doc.count).toBe(0)
  })
})
