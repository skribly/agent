/*
 * Tests of the find bar of the built-in browser (src/shared/browser-find.ts, src/main/browser-keys.ts): the key that
 * opens it on every system and keyboard layout, and the count made of Chromium's reports.
 */
import type { WebContents } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { watchFindKey } from '../src/main/browser-keys'
import { countFrom, isFindKey, NO_COUNT, type FindCount, type FindReport } from '../src/shared/browser-find'

const press = (patch: Partial<Parameters<typeof isFindKey>[0]> = {}) => ({
  key: 'f',
  code: 'KeyF',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...patch
})
const report = (matches: number, activeMatchOrdinal: number, finalUpdate = true): FindReport => ({
  requestId: 1,
  matches,
  activeMatchOrdinal,
  finalUpdate
})
const count = (at: number, matches: number): FindCount => ({ at, matches, done: true })

const type = (input: Partial<Electron.Input>) => {
  Object.defineProperty(process, 'platform', { value: 'linux' })
  let listener: ((event: { preventDefault: () => void }, input: Electron.Input) => void) | undefined
  const guest = { id: 7, on: (_name: string, fn: typeof listener) => (listener = fn) } as unknown as WebContents
  const reported: number[] = []
  const preventDefault = vi.fn<() => void>()
  watchFindKey(guest, (id) => reported.push(id))
  listener?.({ preventDefault }, {
    type: 'keyDown',
    key: 'f',
    code: 'KeyF',
    control: true,
    meta: false,
    alt: false,
    shift: false,
    ...input
  } as Electron.Input)
  return { reported, taken: preventDefault.mock.calls.length > 0 }
}

describe('the key of the find bar', () => {
  it('is Ctrl+F, and Command+F alone on a Mac, where Ctrl+F moves the caret', () => {
    expect(isFindKey(press({ ctrlKey: true }), false)).toBe(true)
    expect(isFindKey(press({ metaKey: true }), false)).toBe(false)
    expect(isFindKey(press({ metaKey: true }), true)).toBe(true)
    expect(isFindKey(press({ ctrlKey: true }), true)).toBe(false)
  })

  it('leaves F alone, AltGr and Shift with it to the page', () => {
    expect(isFindKey(press(), false)).toBe(false)
    expect(isFindKey(press({ ctrlKey: true, altKey: true }), false)).toBe(false)
    expect(isFindKey(press({ ctrlKey: true, shiftKey: true }), false)).toBe(false)
  })

  it('follows the letter on a Latin layout and the place of the key on any other', () => {
    expect(isFindKey(press({ ctrlKey: true, key: 'f', code: 'KeyY' }), false)).toBe(true)
    expect(isFindKey(press({ ctrlKey: true, key: 'u', code: 'KeyF' }), false)).toBe(false)
    expect(isFindKey(press({ ctrlKey: true, key: 'а', code: 'KeyF' }), false)).toBe(true)
  })
})

describe('the key pressed in the page of a tab', () => {
  const platform = process.platform
  afterEach(() => void Object.defineProperty(process, 'platform', { value: platform }))

  it('is taken from the page and reported with the id of the page', () => {
    expect(type({})).toEqual({ reported: [7], taken: true })
  })

  it('stays with the page when it is another key or the key going up', () => {
    expect(type({ key: 'g', code: 'KeyG' })).toEqual({ reported: [], taken: false })
    expect(type({ type: 'keyUp' })).toEqual({ reported: [], taken: false })
  })
})

describe('the count of the find bar', () => {
  it('waits for the last report before it says that nothing was found', () => {
    expect(countFrom(NO_COUNT, report(0, 0, false))).toEqual(NO_COUNT)
    expect(countFrom(NO_COUNT, report(0, 0))).toEqual({ matches: 0, at: 0, done: true })
  })

  it('keeps the current match when a report does not name one', () => {
    expect(countFrom(count(2, 5), report(5, 0, false))).toEqual({ matches: 5, at: 2, done: false })
    expect(countFrom(count(5, 5), report(3, 0))).toEqual(count(3, 3))
  })
})
