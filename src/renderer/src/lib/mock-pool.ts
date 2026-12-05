/*
 * Demo data of busy-folder detection and the worktree pool: the main folder of the demo project is held by SKLEP-142,
 * so starting another task offers "Pracuj równolegle", and the pool has one free worktree that "Usuń wolne worktree"
 * removes. It is attached to mockApi in ./mock.
 */

import type { Api, PoolInfo } from '@shared/types'

type PoolApi = Pick<Api, 'taskBusy' | 'taskWorktreeRelease' | 'worktreePool' | 'worktreePoolClean'>

const pool: PoolInfo = { free: 1, used: 1 }

export function createPoolMockApi(): PoolApi {
  return {
    async taskBusy(_projectId, key) {
      if (key === 'SKLEP-142') return { busy: false, branch: 'feature/SKLEP-142-kod-rabatowy', dirty: true }
      return {
        busy: true,
        branch: 'feature/SKLEP-142-kod-rabatowy',
        dirty: true,
        by: { key: 'SKLEP-142', title: 'Kod rabatowy w koszyku', branch: 'feature/SKLEP-142-kod-rabatowy' }
      }
    },
    async taskWorktreeRelease() {
      pool.free += 1
      pool.used = Math.max(0, pool.used - 1)
      return { released: true }
    },
    async worktreePool() {
      return { ...pool }
    },
    async worktreePoolClean() {
      const removed = pool.free
      pool.free = 0
      return { ...pool, removed }
    }
  }
}
