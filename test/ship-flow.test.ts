/*
 * Tests the plan for committing, pushing and opening a pull request from a session.
 */
import { describe, expect, it } from 'vitest'
import { shipBlockers, shipSteps } from '../src/shared/ship-flow'
import type { GitFile, GitStatus } from '../src/shared/types'

const file = (kind: GitFile['kind'] = 'modified') => ({ path: 'a.ts', kind, staged: false }) as GitFile
const status = (over: Partial<GitStatus> = {}): GitStatus => ({
  isRepo: true,
  branch: 'feat/x',
  upstream: 'origin/feat/x',
  ahead: 0,
  behind: 0,
  files: [file()],
  ...over
})
const forge = { remote: true, authenticated: true }

describe('shipSteps', () => {
  it('commits, pushes and opens a request when files changed', () => {
    expect(shipSteps({ status: status() })).toEqual(['commit', 'push', 'pr'])
  })
  it('only pushes when commits are ahead', () => {
    expect(shipSteps({ status: status({ files: [], ahead: 2 }) })).toEqual(['push', 'pr'])
  })
  it('pushes a branch without upstream', () => {
    expect(shipSteps({ status: status({ files: [], upstream: undefined }) })).toEqual(['push', 'pr'])
  })
  it('only opens a request when everything is pushed', () => {
    expect(shipSteps({ status: status({ files: [] }) })).toEqual(['pr'])
  })
})

describe('shipBlockers', () => {
  it('lets a topic branch through', () => {
    expect(shipBlockers({ status: status(), forge })).toEqual([])
  })
  it('stops on a base branch', () => {
    expect(shipBlockers({ status: status({ branch: 'main' }), forge })).toHaveLength(1)
    expect(shipBlockers({ status: status({ branch: 'trunk' }), base: 'trunk', forge })).toHaveLength(1)
    expect(shipBlockers({ status: status({ branch: 'develop' }), base: 'trunk', forge })).toEqual([])
  })
  it('stops on conflicts, a branch behind and a missing login', () => {
    const out = shipBlockers({
      status: status({ behind: 1, files: [file('conflict')] }),
      forge: { remote: true, authenticated: false }
    })
    expect(out).toHaveLength(3)
  })
  it('stops when there is nothing to send', () => {
    expect(shipBlockers({ status: status({ files: [] }), forge })).toEqual(['Nie ma nic do zapisania ani wypchnięcia.'])
  })
  it('stops outside a repository and without a forge', () => {
    expect(shipBlockers({ status: status({ isRepo: false }) })).toHaveLength(1)
    expect(shipBlockers({ status: status(), forge: { remote: false } })).toHaveLength(1)
  })
})
