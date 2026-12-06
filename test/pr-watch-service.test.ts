/*
 * Tests of the pull request watcher in the main process with `gh` faked: a watch stopped while a poll is waiting
 * for its answer stays stopped and gets no update, and a running watch still takes the answer of its poll.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PR_WATCH_POLL_MS, type PrWatchSnapshot } from '../src/shared/pr-watch'

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false }]
  },
  app: { on: () => undefined }
}))
const events: Array<{ name: string; payload: unknown }> = []
vi.mock('../src/main/bus', () => ({ emit: (name: string, payload: unknown) => events.push({ name, payload }) }))
vi.mock('../src/main/services/network', () => ({ isNetworkSwitchOn: () => false }))
const ghPrSnapshot = vi.fn<(projectId: string, ref: string) => Promise<PrWatchSnapshot>>()
vi.mock('../src/main/services/github', () => ({ ghPrSnapshot }))

const { prWatchList, prWatchStart, prWatchStop, stopPrWatcher } = await import('../src/main/services/pr-watch')

const snapshot = (updatedAt: string): PrWatchSnapshot => ({
  number: 7,
  title: 'Add the thing',
  state: 'OPEN',
  url: 'https://example.invalid/pull/7',
  updatedAt
})

afterEach(() => {
  stopPrWatcher()
  vi.useRealTimers()
})

describe('the pull request watcher', () => {
  it('keeps a watch stopped while its poll was waiting for gh', async () => {
    vi.useFakeTimers()
    ghPrSnapshot.mockResolvedValueOnce(snapshot('2026-12-06T10:00:00Z'))
    const watch = await prWatchStart({ projectId: 'p1', ref: '7', chatId: 'c1' })
    let answer: ((value: PrWatchSnapshot) => void) | undefined
    ghPrSnapshot.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve
      })
    )
    await vi.advanceTimersByTimeAsync(PR_WATCH_POLL_MS)
    expect(ghPrSnapshot).toHaveBeenCalledTimes(2)
    prWatchStop(watch.id)
    events.length = 0
    answer?.(snapshot('2026-12-06T11:00:00Z'))
    await vi.advanceTimersByTimeAsync(0)
    expect(prWatchList('c1')).toEqual([])
    expect(events).toEqual([])
  })

  it('applies the answer of a poll to a running watch', async () => {
    vi.useFakeTimers()
    ghPrSnapshot.mockReset()
    ghPrSnapshot.mockResolvedValueOnce({ ...snapshot('2026-12-06T10:00:00Z'), number: 8 })
    const watch = await prWatchStart({ projectId: 'p1', ref: '8', chatId: 'c2' })
    ghPrSnapshot.mockImplementation(async (_projectId, ref) => ({
      ...snapshot(ref === '8' ? '2026-12-06T12:00:00Z' : '2026-12-06T11:00:00Z'),
      number: Number(ref)
    }))
    await vi.advanceTimersByTimeAsync(PR_WATCH_POLL_MS)
    expect(prWatchList('c2')).toEqual([expect.objectContaining({ id: watch.id, updatedAt: '2026-12-06T12:00:00Z' })])
  })
})
