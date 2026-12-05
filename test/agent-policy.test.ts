/*
 * Tests of the managed policy: a malformed file is ignored, the strictest cap of each field wins when several
 * files apply, a permission mode above the cap is lowered, and an empty allowed-agents intersection stays empty.
 */
import { describe, expect, it } from 'vitest'
import {
  EMPTY_POLICY,
  agentAllowed,
  capPermissionMode,
  mergePolicies,
  modeWithinPolicy,
  normalizePolicy,
  type AgentPolicy,
  type PolicySource
} from '../src/shared/agent-policy'

const src = (kind: PolicySource['kind'], path: string): PolicySource => ({ kind, path })

const asPolicy = (value: unknown): AgentPolicy => {
  const policy = normalizePolicy(value)
  if (!policy) throw new Error('expected a policy')
  return policy
}

describe('agent policy', () => {
  it('ignores a missing or empty value', () => {
    expect(normalizePolicy(undefined)).toBeUndefined()
    expect(normalizePolicy({ version: 1 })).toBeUndefined()
    expect(normalizePolicy({ maxPermissionMode: 'root' })).toBeUndefined()
  })

  it('keeps only known caps', () => {
    expect(
      asPolicy({
        version: 99,
        maxPermissionMode: 'accept-edits',
        agentGuardRequired: true,
        networkOffRequired: 'yes',
        denyAutoUpdate: true,
        allowedAgents: ['claude', 'nope space', 'codex', 'claude']
      })
    ).toEqual({
      version: 1,
      maxPermissionMode: 'accept-edits',
      agentGuardRequired: true,
      denyAutoUpdate: true,
      allowedAgents: ['claude', 'codex']
    })
  })

  it('takes the strictest cap of each field when files are merged', () => {
    const effective = mergePolicies([
      {
        policy: asPolicy({ maxPermissionMode: 'full', allowedAgents: ['claude', 'codex', 'gemini'] }),
        source: src('home', '/home/policy.json')
      },
      {
        policy: asPolicy({
          maxPermissionMode: 'accept-edits',
          agentGuardRequired: true,
          allowedAgents: ['claude', 'cursor']
        }),
        source: src('project', '/repo/.skribly/policy.json')
      },
      {
        policy: asPolicy({ networkOffRequired: true, denyAutoUpdate: true }),
        source: src('machine', '/data/policy.json')
      }
    ])
    expect(effective.maxPermissionMode).toBe('accept-edits')
    expect(effective.agentGuardRequired).toBe(true)
    expect(effective.networkOffRequired).toBe(true)
    expect(effective.denyAutoUpdate).toBe(true)
    expect(effective.allowedAgents).toEqual(['claude'])
    expect(effective.sources.map((s) => s.kind)).toEqual(['home', 'project', 'machine'])
  })

  it('lowers a permission mode that is above the cap and leaves a lower one alone', () => {
    expect(capPermissionMode('full', 'supervised')).toBe('supervised')
    expect(capPermissionMode('accept-edits', 'full')).toBe('accept-edits')
    expect(capPermissionMode('full', undefined)).toBe('full')
    expect(modeWithinPolicy('auto', 'accept-edits')).toBe(false)
    expect(modeWithinPolicy('supervised', 'accept-edits')).toBe(true)
  })

  it('treats an empty intersection of allowed agents as none, and no list as all', () => {
    const none = mergePolicies([
      { policy: asPolicy({ allowedAgents: ['claude'] }), source: src('machine', 'a') },
      { policy: asPolicy({ allowedAgents: ['codex'] }), source: src('project', 'b') }
    ])
    expect(none.allowedAgents).toEqual([])
    expect(agentAllowed('claude', none)).toBe(false)
    expect(agentAllowed('claude', EMPTY_POLICY)).toBe(true)
  })

  it('returns an empty effective policy when nothing applies', () => {
    expect(mergePolicies([])).toEqual(EMPTY_POLICY)
  })
})
