/*
 * Tests of waiting for the person before a native question: a focused window is used at once, an app in the
 * background waits for the next window that gains the focus (a destroyed one does not count), an abort ends the wait
 * without a window, and the listener on Electron's app is removed once the wait ends. Nothing here focuses a window.
 */
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { appFocusSource, whenFocused, type FocusWindow } from '../src/main/focus-wait'

class FakeWindow implements FocusWindow {
  focused = false
  destroyed = false
  focusCalls = 0
  constructor(readonly name: string) {}
  isDestroyed(): boolean {
    return this.destroyed
  }
  isFocused(): boolean {
    return this.focused
  }
  focus(): void {
    this.focusCalls += 1
  }
}

function fakeApp(windows: FakeWindow[]) {
  const app = new EventEmitter()
  const BrowserWindow = { getFocusedWindow: () => windows.find((w) => w.focused) ?? null }
  const gainFocus = (win: FakeWindow): void => {
    for (const w of windows) w.focused = w === win
    app.emit('browser-window-focus', {}, win)
  }
  return { app, source: appFocusSource<FakeWindow>(app, BrowserWindow), gainFocus }
}

const settled = async <T>(promise: Promise<T>): Promise<{ done: boolean; value?: T }> => {
  let state: { done: boolean; value?: T } = { done: false }
  void promise.then((value) => (state = { done: true, value }))
  await new Promise((resolve) => setTimeout(resolve, 0))
  return state
}

describe('whenFocused', () => {
  it('uses the focused window at once and focuses nothing', async () => {
    const main = new FakeWindow('main')
    main.focused = true
    const { app, source } = fakeApp([main])
    await expect(whenFocused(source)).resolves.toBe(main)
    expect(main.focusCalls).toBe(0)
    expect(app.listenerCount('browser-window-focus')).toBe(0)
  })

  it('waits while the app is in the background and goes on when a window gains the focus', async () => {
    const main = new FakeWindow('main')
    const { app, source, gainFocus } = fakeApp([main])
    const wait = whenFocused(source)
    expect((await settled(wait)).done).toBe(false)
    expect(app.listenerCount('browser-window-focus')).toBe(1)
    gainFocus(main)
    await expect(wait).resolves.toBe(main)
    expect(main.focusCalls).toBe(0)
    expect(app.listenerCount('browser-window-focus')).toBe(0)
  })

  it('keeps waiting past a destroyed window and takes the next live one', async () => {
    const gone = new FakeWindow('gone')
    gone.destroyed = true
    const next = new FakeWindow('next')
    const { source, gainFocus } = fakeApp([gone, next])
    const wait = whenFocused(source)
    gainFocus(gone)
    expect((await settled(wait)).done).toBe(false)
    gainFocus(next)
    await expect(wait).resolves.toBe(next)
  })

  it('does not count a focused window that was destroyed', async () => {
    const main = new FakeWindow('main')
    main.focused = true
    main.destroyed = true
    const { source } = fakeApp([main])
    expect((await settled(whenFocused(source))).done).toBe(false)
  })

  it('ends without a window when the caller aborts, before or during the wait', async () => {
    const main = new FakeWindow('main')
    main.focused = true
    const { app, source } = fakeApp([main])
    const early = new AbortController()
    early.abort()
    await expect(whenFocused(source, early.signal)).resolves.toBeUndefined()
    main.focused = false
    const late = new AbortController()
    const wait = whenFocused(source, late.signal)
    expect((await settled(wait)).done).toBe(false)
    late.abort()
    await expect(wait).resolves.toBeUndefined()
    expect(app.listenerCount('browser-window-focus')).toBe(0)
  })

  it('answers each waiting question once, from one focus event', async () => {
    const main = new FakeWindow('main')
    const { app, source, gainFocus } = fakeApp([main])
    const first = whenFocused(source)
    const second = whenFocused(source)
    expect(app.listenerCount('browser-window-focus')).toBe(2)
    gainFocus(main)
    await expect(Promise.all([first, second])).resolves.toEqual([main, main])
    expect(app.listenerCount('browser-window-focus')).toBe(0)
  })
})
