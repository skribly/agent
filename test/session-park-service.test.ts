/*
 * Tests the main-process store of pinned, snoozed and settled sessions on an in-memory data folder: a change is
 * announced once and saved after a short pause, a change that changes nothing is neither announced nor saved,
 * freezeParks saves a pending change at once, forgetPark and pruneParks drop records, and a damaged saved file
 * cannot break the list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Mod from '../src/main/services/session-park'

const files = new Map<string, unknown>()
const emit = vi.fn<(channel: string, payload: unknown) => void>()

vi.mock('../src/main/store', () => ({
  readJson: <T>(name: string, fallback: T): T => (files.has(name) ? (files.get(name) as T) : fallback),
  writeJson: <T>(name: string, value: T): T => (files.set(name, JSON.parse(JSON.stringify(value))), value)
}))
vi.mock('../src/main/bus', () => ({ emit }))

type Service = typeof Mod
let svc: Service

beforeEach(async () => {
  files.clear()
  emit.mockClear()
  vi.useFakeTimers()
  vi.resetModules()
  svc = await import('../src/main/services/session-park')
})
afterEach(() => vi.useRealTimers())

describe('session park service', () => {
  it('announces a change once and saves it after a pause', () => {
    svc.setPark('a', { pinned: true })
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit.mock.calls[0]?.[0]).toBe('park:update')
    expect(files.has('session-park')).toBe(false)
    vi.advanceTimersByTime(600)
    expect(files.get('session-park')).toEqual({ a: { pinned: true } })
  })

  it('ignores a change that changes nothing', () => {
    svc.setPark('a', { pinned: true })
    vi.advanceTimersByTime(600)
    emit.mockClear()
    files.delete('session-park')
    svc.setPark('a', { pinned: true })
    vi.advanceTimersByTime(600)
    expect(emit).not.toHaveBeenCalled()
    expect(files.has('session-park')).toBe(false)
  })

  it('saves the order of a whole list as one change', () => {
    svc.orderSessions(['b', 'a'])
    expect(emit).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(600)
    expect(files.get('session-park')).toEqual({ a: { order: 2 }, b: { order: 1 } })
  })

  it('saves a pending change at once on freeze', () => {
    svc.setPark('a', { snoozeUntil: 1_700_000_000_000 })
    svc.freezeParks()
    expect(files.get('session-park')).toEqual({ a: { snoozeUntil: 1_700_000_000_000 } })
  })

  it('forgets one session and prunes the ones that are gone', () => {
    svc.setPark('a', { pinned: true })
    svc.setPark('b', { snoozeUntil: 'forever' })
    svc.setPark('c', { pinned: true })
    svc.forgetPark('a')
    expect(Object.keys(svc.listParks())).toEqual(['b', 'c'])
    emit.mockClear()
    svc.forgetPark('missing')
    expect(emit).not.toHaveBeenCalled()
    svc.pruneParks(['c'])
    expect(Object.keys(svc.listParks())).toEqual(['c'])
    emit.mockClear()
    svc.pruneParks(['c', 'other'])
    expect(emit).not.toHaveBeenCalled()
  })

  it('drops damaged saved records', async () => {
    files.set('session-park', { a: { pinned: 'yes' }, b: { pinned: true }, c: 'bad' })
    vi.resetModules()
    svc = await import('../src/main/services/session-park')
    expect(svc.listParks()).toEqual({ b: { pinned: true } })
  })
})
