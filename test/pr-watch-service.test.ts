/*
 * Tests the main-process pull request watcher with a fake GitHub reader, a fake window list and fake timers: a watch
 * starts with a notice in its chat, the same pull request in the same chat is not watched twice, a bad reference is
 * refused, a tick announces only a real change, a merged pull request ends the watch, ten quiet ticks end it too,
 * nothing is read while no window is visible or the network switch is on, and two watches started in the same
 * millisecond keep apart.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Mod from '../src/main/services/pr-watch'
import type { PrWatchSnapshot } from '../src/shared/pr-watch'

const emit = vi.fn<(channel: string, payload: unknown) => void>()
const snapshot = vi.fn<(projectId: string, ref: string) => Promise<PrWatchSnapshot>>()
let visible = true
let offline = false

vi.mock('electron', () => ({
  app: { on: vi.fn<(event: string, listener: unknown) => void>() },
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, isVisible: () => visible, isMinimized: () => false }]
  }
}))
vi.mock('../src/main/bus', () => ({ emit }))
vi.mock('../src/main/services/network', () => ({ isNetworkSwitchOn: () => offline }))
vi.mock('../src/main/services/github', () => ({ ghPrSnapshot: snapshot }))

let svc: typeof Mod
const open = (updatedAt: string): PrWatchSnapshot => ({
  number: 7,
  title: 'Add pools',
  state: 'OPEN',
  url: 'https://github.com/o/r/pull/7',
  updatedAt
})

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(1_700_000_000_000)
  visible = true
  offline = false
  emit.mockReset()
  snapshot.mockReset()
  vi.resetModules()
  svc = await import('../src/main/services/pr-watch')
})

afterEach(() => {
  svc.stopPrWatcher()
  vi.useRealTimers()
})

const tick = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(30_000)
}
const chatNotices = (): unknown[] =>
  emit.mock.calls.filter(([channel]) => channel === 'chat:event').map(([, p]) => (p as { event: unknown }).event)

describe('pull request watcher', () => {
  it('starts with a notice in the chat and does not watch the same pull request twice', async () => {
    snapshot.mockResolvedValue(open('1'))
    const first = await svc.prWatchStart({ projectId: 'p', ref: '7', chatId: 'c' })
    const again = await svc.prWatchStart({ projectId: 'p', ref: 'https://github.com/o/r/pull/7', chatId: 'c' })
    expect(again.id).toBe(first.id)
    expect(chatNotices()).toEqual([{ t: 'tool', name: 'PR', detail: 'PR #7 (OPEN): Add pools' }])
    expect(svc.prWatchList('c')).toHaveLength(1)
    expect(svc.prWatchList('other')).toHaveLength(0)
  })

  it('refuses a bad reference and a missing project', async () => {
    await expect(svc.prWatchStart({ projectId: 'p', ref: 'abc' })).rejects.toThrow('Niepoprawny numer')
    await expect(svc.prWatchStart({ projectId: ' ', ref: '7' })).rejects.toThrow('Brak projektu.')
    expect(snapshot).not.toHaveBeenCalled()
  })

  it('keeps apart two watches started in the same millisecond', async () => {
    snapshot.mockResolvedValue(open('1'))
    const a = await svc.prWatchStart({ projectId: 'p', ref: '7', chatId: 'a' })
    const b = await svc.prWatchStart({ projectId: 'p', ref: '7', chatId: 'b' })
    expect(a.id).not.toBe(b.id)
    expect(svc.prWatchList()).toHaveLength(2)
  })

  it('announces a change, then the merge, and stops', async () => {
    snapshot.mockResolvedValue(open('1'))
    await svc.prWatchStart({ projectId: 'p', ref: '7', chatId: 'c' })
    await tick()
    expect(chatNotices()).toHaveLength(1)
    snapshot.mockResolvedValue(open('2'))
    await tick()
    expect(chatNotices()).toHaveLength(2)
    snapshot.mockResolvedValue({ ...open('3'), state: 'MERGED' })
    await tick()
    expect(chatNotices().at(-1)).toEqual({ t: 'tool', name: 'PR', detail: 'PR #7 został zmergowany.' })
    expect(svc.prWatchList()).toHaveLength(0)
  })

  it('ends a watch after ten quiet ticks', async () => {
    snapshot.mockResolvedValue(open('1'))
    await svc.prWatchStart({ projectId: 'p', ref: '7' })
    await vi.advanceTimersByTimeAsync(10 * 30_000)
    expect(svc.prWatchList()).toHaveLength(0)
    const last = emit.mock.calls.at(-1)?.[1] as { notice: string }
    expect(last.notice).toBe('PR #7 nic się nie zmienił — kończę śledzenie.')
  })

  it('reads nothing while no window is visible or the network switch is on', async () => {
    snapshot.mockResolvedValue(open('1'))
    await svc.prWatchStart({ projectId: 'p', ref: '7' })
    snapshot.mockClear()
    visible = false
    await tick()
    visible = true
    offline = true
    await tick()
    expect(snapshot).not.toHaveBeenCalled()
  })

  it('stops a watch on request', async () => {
    snapshot.mockResolvedValue(open('1'))
    const watch = await svc.prWatchStart({ projectId: 'p', ref: '7' })
    svc.prWatchStop(watch.id)
    snapshot.mockClear()
    await tick()
    expect(snapshot).not.toHaveBeenCalled()
    expect(svc.prWatchList()).toEqual([])
  })
})
