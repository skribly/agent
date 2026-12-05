/*
 * A managed policy that caps permission modes and a few other agent settings for every project on the machine
 * or in a team. Pure: it only normalises, merges and applies the rules. The files themselves are read in the
 * main process.
 *
 * Several files may apply at once (a machine file in the app data folder, an optional ~/.skribly/policy.json,
 * and a .skribly/policy.json in the project or a parent up to the git root). The strictest cap of each field
 * wins, so a team file cannot loosen a machine cap, and a person cannot loosen either of them from Settings.
 * A missing or malformed file is ignored. Nothing is fetched from the network.
 */
import { isPermissionMode, PERMISSION_MODES, type PermissionMode } from './permission-mode'
import type { AgentId } from './types'

export const POLICY_VERSION = 1 as const

export type PolicySourceKind = 'machine' | 'home' | 'project'

export interface PolicySource {
  kind: PolicySourceKind
  path: string
}

export interface AgentPolicy {
  version: typeof POLICY_VERSION
  maxPermissionMode?: PermissionMode
  agentGuardRequired?: boolean
  networkOffRequired?: boolean
  denyAutoUpdate?: boolean
  allowedAgents?: AgentId[]
}

export interface EffectivePolicy {
  maxPermissionMode?: PermissionMode
  agentGuardRequired: boolean
  networkOffRequired: boolean
  denyAutoUpdate: boolean
  allowedAgents?: AgentId[]
  sources: PolicySource[]
}

export const EMPTY_POLICY: EffectivePolicy = {
  agentGuardRequired: false,
  networkOffRequired: false,
  denyAutoUpdate: false,
  sources: []
}

export interface PolicySnapshot {
  effective: EffectivePolicy
  machine: AgentPolicy | undefined
}

export const EMPTY_SNAPSHOT: PolicySnapshot = { effective: EMPTY_POLICY, machine: undefined }

const rank = (mode: PermissionMode): number => PERMISSION_MODES.indexOf(mode)

export const capPermissionMode = (requested: PermissionMode, max?: PermissionMode): PermissionMode =>
  max && rank(requested) > rank(max) ? max : requested

export const modeWithinPolicy = (mode: PermissionMode, max?: PermissionMode): boolean => !max || rank(mode) <= rank(max)

export function normalizePolicy(value: unknown): AgentPolicy | undefined {
  if (!value || typeof value !== 'object') return undefined
  const rec = value as Record<string, unknown>
  const out: AgentPolicy = { version: POLICY_VERSION }
  if (isPermissionMode(rec.maxPermissionMode)) out.maxPermissionMode = rec.maxPermissionMode
  if (rec.agentGuardRequired === true) out.agentGuardRequired = true
  if (rec.networkOffRequired === true) out.networkOffRequired = true
  if (rec.denyAutoUpdate === true) out.denyAutoUpdate = true
  if (Array.isArray(rec.allowedAgents)) {
    const agents = rec.allowedAgents.filter(
      (id): id is AgentId => typeof id === 'string' && /^[a-z][a-z0-9:_-]*$/i.test(id)
    )
    if (agents.length) out.allowedAgents = [...new Set(agents)]
  }
  return out.maxPermissionMode ||
    out.agentGuardRequired ||
    out.networkOffRequired ||
    out.denyAutoUpdate ||
    out.allowedAgents
    ? out
    : undefined
}

export function mergePolicies(parts: Array<{ policy: AgentPolicy; source: PolicySource }>): EffectivePolicy {
  const used = parts.filter((p) => p.policy)
  if (!used.length) return { ...EMPTY_POLICY }
  const out: EffectivePolicy = { ...EMPTY_POLICY, sources: used.map((p) => p.source) }
  for (const { policy } of used) {
    if (policy.maxPermissionMode) {
      out.maxPermissionMode = out.maxPermissionMode
        ? capPermissionMode(policy.maxPermissionMode, out.maxPermissionMode)
        : policy.maxPermissionMode
    }
    if (policy.agentGuardRequired) out.agentGuardRequired = true
    if (policy.networkOffRequired) out.networkOffRequired = true
    if (policy.denyAutoUpdate) out.denyAutoUpdate = true
    if (policy.allowedAgents) {
      const allowed = policy.allowedAgents
      out.allowedAgents = out.allowedAgents ? out.allowedAgents.filter((id) => allowed.includes(id)) : [...allowed]
    }
  }
  if (out.allowedAgents && !out.allowedAgents.length) out.allowedAgents = []
  return out
}

export const agentAllowed = (agent: string, policy: EffectivePolicy): boolean =>
  !policy.allowedAgents || policy.allowedAgents.includes(agent as AgentId)
