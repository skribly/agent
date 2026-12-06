/*
 * Tests that two pull request watches started in the same millisecond get their own ids, so the second one does not
 * replace the first in the watch list.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PrWatchSnapshot } from '../src/shared/pr-watch'

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [] },
  app: { on: () => undefined }
}))
vi.mock('../src/main/bus', () => ({ emit: () => undefined }))
vi.mock('../src/main/services/network', () => ({ isNetworkSwitchOn: () => false }))
vi.mock('../src/main/services/github', () => ({
  ghPrSnapshot: async (_projectId: string, ref: string): Promise<PrWatchSnapshot> => ({
    number: Number(ref),
    title: `Pull request ${ref}`,
    state: 'OPEN',
    url: `https://example.invalid/pull/${ref}`,
    updatedAt: '2026-12-06T10:00:00Z'
  })
}))

const { prWatchList, prWatchStart, stopPrWatcher } = await import('../src/main/services/pr-watch')

afterEach(() => {
  stopPrWatcher()
  vi.restoreAllMocks()
})

describe('pull request watch ids', () => {
  it('keeps both watches started in the same millisecond', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 6, 10))
    const [first, second] = await Promise.all([
      prWatchStart({ projectId: 'p1', ref: '1' }),
      prWatchStart({ projectId: 'p1', ref: '2' })
    ])
    expect(first.id).not.toBe(second.id)
    expect(
      prWatchList()
        .map((watch) => watch.number)
        .toSorted((a, b) => a - b)
    ).toEqual([1, 2])
  })
})
