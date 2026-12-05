/*
 * Tests of bringing the main window forward: a live window is shown and focused, a minimised one is restored, and a
 * window Electron already destroyed (closed on macOS, then the tray clicked) is replaced by a new one instead of being
 * touched, which throws "Object has been destroyed" in Electron. The end-to-end switch is on only for SKRIBLY_E2E_QUIET=1.
 */
import { describe, expect, it } from 'vitest'
import { showOrCreate, showsQuietly, type ShowableWindow } from '../src/main/window-show'

class FakeWindow implements ShowableWindow {
  calls: string[] = []
  destroyed = false
  minimized = false
  private live(name: string): void {
    if (this.destroyed) throw new TypeError('Object has been destroyed')
    this.calls.push(name)
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  isMinimized(): boolean {
    this.live('isMinimized')
    return this.minimized
  }
  restore(): void {
    this.live('restore')
    this.minimized = false
  }
  show(): void {
    this.live('show')
  }
  focus(): void {
    this.live('focus')
  }
  close(): void {
    this.destroyed = true
  }
}

const factory = () => {
  const made: FakeWindow[] = []
  return { made, create: () => made[made.push(new FakeWindow()) - 1] }
}

describe('showOrCreate', () => {
  it('creates the window when there is none', () => {
    const { made, create } = factory()
    expect(showOrCreate(undefined, create)).toBe(made[0])
    expect(made).toHaveLength(1)
  })

  it('shows and focuses a live window without creating another', () => {
    const { made, create } = factory()
    const win = new FakeWindow()
    expect(showOrCreate(win, create)).toBe(win)
    expect(win.calls).toEqual(['isMinimized', 'show', 'focus'])
    expect(made).toHaveLength(0)
  })

  it('restores a minimised window before showing it', () => {
    const { create } = factory()
    const win = new FakeWindow()
    win.minimized = true
    showOrCreate(win, create)
    expect(win.calls).toEqual(['isMinimized', 'restore', 'show', 'focus'])
  })

  it('replaces a window that was closed and destroyed instead of showing it', () => {
    const { made, create } = factory()
    const win = new FakeWindow()
    win.close()
    const shown = showOrCreate(win, create)
    expect(made).toHaveLength(1)
    expect(shown).toBe(made[0])
    expect(shown).not.toBe(win)
    expect(win.calls).toEqual([])
  })
})

describe('showsQuietly', () => {
  it('is on only for SKRIBLY_E2E_QUIET=1', () => {
    expect(showsQuietly({ SKRIBLY_E2E_QUIET: '1' })).toBe(true)
    expect(showsQuietly({ SKRIBLY_E2E_QUIET: 'true' })).toBe(false)
    expect(showsQuietly({})).toBe(false)
  })
})
