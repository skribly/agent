/*
 * Tests the main-process concurrency pools with made-up settings: no pool name never waits, a pool lets in up to its
 * limit (1 when it is not configured) and hands a released place to the next waiter in order, names match without
 * regard to case, an aborted wait gives up, and cancelling a run frees its places and its waiters.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Mod from '../src/main/services/concurrency-pools'

let pools: unknown = []
vi.mock('../src/main/services/settings', () => ({ getSettings: () => ({ concurrencyPools: pools }) }))

type Service = typeof Mod
let svc: Service

const state = (p: Promise<boolean>): Promise<boolean | 'waiting'> =>
  Promise.race([p, new Promise<'waiting'>((r) => setTimeout(() => r('waiting'), 5))])

beforeEach(async () => {
  pools = [{ name: 'GPU', limit: 2 }]
  vi.resetModules()
  svc = await import('../src/main/services/concurrency-pools')
})

describe('concurrency pools service', () => {
  it('never waits without a pool name', async () => {
    expect(await svc.acquirePool(undefined, 'a')).toBe(true)
    expect(await svc.acquirePool('   ', 'b')).toBe(true)
  })

  it('lets in up to the limit and hands a released place on in order', async () => {
    expect(await svc.acquirePool('gpu', 'a')).toBe(true)
    expect(await svc.acquirePool('GPU', 'b')).toBe(true)
    const c = svc.acquirePool('Gpu', 'c')
    const d = svc.acquirePool('gpu', 'd')
    expect(await state(c)).toBe('waiting')
    svc.releasePool('gpu', 'a')
    expect(await state(c)).toBe(true)
    expect(await state(d)).toBe('waiting')
    svc.releasePool('gpu', 'b')
    expect(await state(d)).toBe(true)
  })

  it('uses a limit of one for a pool that is not configured', async () => {
    expect(await svc.acquirePool('db', 'a')).toBe(true)
    expect(await state(svc.acquirePool('db', 'b'))).toBe('waiting')
  })

  it('gives up when the wait is aborted', async () => {
    pools = [{ name: 'one', limit: 1 }]
    await svc.acquirePool('one', 'a')
    const ctrl = new AbortController()
    const b = svc.acquirePool('one', 'b', ctrl.signal)
    ctrl.abort()
    expect(await b).toBe(false)
    const done = new AbortController()
    done.abort()
    expect(await svc.acquirePool('other', 'c', done.signal)).toBe(false)
  })

  it('cancels a run: its waiters get false and its places are freed', async () => {
    pools = [{ name: 'one', limit: 1 }]
    await svc.acquirePool('one', 'run1:step1')
    const mine = svc.acquirePool('one', 'run1:step2')
    const other = svc.acquirePool('one', 'run2:step1')
    svc.cancelPoolWaiters('run1')
    expect(await mine).toBe(false)
    expect(await state(other)).toBe(true)
  })
})
