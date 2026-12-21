/*
 * netFetch gives up on a server that does not answer: a call with no signal of its own is cut after the time to the
 * first response, and a call that has one keeps its own signal working.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { netFetch, registerNetworkSwitch } from '../src/main/services/network'

const silent = (input: string | URL, init?: RequestInit): Promise<Response> =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
  })

describe('netFetch time to first response', () => {
  beforeEach(() => {
    registerNetworkSwitch(() => false)
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  it('rejects when the server never answers', async () => {
    const call = netFetch('updates', 'https://example.test/feed', undefined, silent)
    const outcome = call.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(await outcome).toMatchObject({ name: 'TimeoutError' })
  })

  it('still honours the signal of the caller', async () => {
    const own = new AbortController()
    const call = netFetch('updates', 'https://example.test/feed', { signal: own.signal }, silent)
    const outcome = call.catch((error: unknown) => error)
    own.abort(new DOMException('stop', 'AbortError'))
    expect(await outcome).toMatchObject({ name: 'AbortError' })
  })

  it('does not cut a body that is still being read after the response came', async () => {
    let signal: AbortSignal | undefined
    const answer = async (_input: string | URL, init?: RequestInit) => {
      signal = init?.signal ?? undefined
      return new Response('ok')
    }
    const response = await netFetch('updates', 'https://example.test/feed', undefined, answer)
    await vi.advanceTimersByTimeAsync(300_000)
    expect(signal?.aborted ?? false).toBe(false)
    expect(await response.text()).toBe('ok')
  })
})
