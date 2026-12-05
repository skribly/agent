/*
 * Asks the public npm registry whether an installed agent's CLI has a newer version, then hands the UI the
 * agent's own update command. The check uses netFetch('agent-cli') so the privacy network switch can stop it;
 * results are cached for a few hours. Agents not installed with npm are skipped.
 */
import type { AgentId } from '@shared/types'
import { isNewer, npmPackageOf, updateCommandOf, type AgentCliUpdate } from '@shared/cli-update'
import { detectAgents } from './agents'
import { isNetworkOff, netFetch, networkBlocked } from './network'

const CACHE_MS = 6 * 60 * 60_000
let cache: { at: number; updates: Partial<Record<AgentId, AgentCliUpdate>> } | undefined

async function latestNpm(pkg: string): Promise<string | undefined> {
  const url = `https://registry.npmjs.org/${encodeURIComponent(pkg)}/latest`
  const response = await netFetch('agent-cli', url, { headers: { accept: 'application/json' } })
  if (!response.ok) return undefined
  const body = (await response.json()) as { version?: unknown }
  return typeof body.version === 'string' && body.version.trim() ? body.version.trim() : undefined
}

export async function agentCliUpdates(force = false): Promise<Partial<Record<AgentId, AgentCliUpdate>>> {
  if (networkBlocked('agent-cli')) return {}
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.updates
  const agents = await detectAgents()
  const candidates = agents.filter((agent) => agent.installed && agent.version && npmPackageOf(agent.install))
  try {
    const found = await Promise.all(
      candidates.map(async (agent) => {
        const pkg = npmPackageOf(agent.install)
        const current = agent.version
        if (!pkg || !current) return undefined
        const latest = await latestNpm(pkg)
        if (!latest || !isNewer(current, latest)) return undefined
        return [agent.id, { current, latest, command: updateCommandOf(agent.install, agent.command) }] as const
      })
    )
    const updates: Partial<Record<AgentId, AgentCliUpdate>> = {}
    for (const row of found) {
      if (row) updates[row[0]] = row[1]
    }
    cache = { at: Date.now(), updates }
    return updates
  } catch (error) {
    if (isNetworkOff(error)) return {}
    throw error
  }
}

export const clearCliUpdateCache = (): void => {
  cache = undefined
}
