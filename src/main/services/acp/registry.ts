/*
 * ACP Registry client for discovering and preparing installation of ACP-compatible agents
 * (W3-A-T16). Reads the registry JSON through the network gate (`acp-registry` entry in the
 * privacy sheet), validates each agent entry with its source URL, and requires explicit user
 * confirmation with full install script preview before any install action is allowed.
 */
import { netFetch } from '../network'

export const DEFAULT_ACP_REGISTRY_URL = 'https://registry.agentclientprotocol.com/agents.json'

export interface AcpRegistryEntry {
  id: string
  name: string
  source: string
  command: string
  args: string[]
  installScript?: string
}

export interface AcpInstallPlan {
  allowed: boolean
  agentId: string
  source: string
  preview: string
  reason?: string
}

export type RegistryFetcher = (url: string) => Promise<Response>

export function parseAcpRegistry(raw: string): AcpRegistryEntry[] {
  const parsed = JSON.parse(raw) as { agents?: unknown }
  if (!Array.isArray(parsed.agents)) {
    throw new Error('ACP registry payload must contain an agents array.')
  }
  const out: AcpRegistryEntry[] = []
  for (const item of parsed.agents) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (
      typeof rec.id !== 'string' ||
      typeof rec.name !== 'string' ||
      typeof rec.source !== 'string' ||
      typeof rec.command !== 'string'
    ) {
      continue
    }
    const args = Array.isArray(rec.args) ? rec.args.filter((a): a is string => typeof a === 'string') : []
    const installScript = typeof rec.installScript === 'string' ? rec.installScript : undefined
    out.push({
      id: rec.id,
      name: rec.name,
      source: rec.source,
      command: rec.command,
      args,
      ...(installScript ? { installScript } : {})
    })
  }
  return out
}

export async function fetchAcpRegistry(
  url: string = DEFAULT_ACP_REGISTRY_URL,
  fetcher?: RegistryFetcher
): Promise<AcpRegistryEntry[]> {
  const response = fetcher ? await fetcher(url) : await netFetch('acp-registry', url, { method: 'GET' })
  if (!response.ok) {
    throw new Error(`ACP registry request failed with HTTP ${response.status}`)
  }
  return parseAcpRegistry(await response.text())
}

export function prepareAcpInstall(entry: AcpRegistryEntry, confirmed: boolean): AcpInstallPlan {
  const preview = entry.installScript ?? `${entry.command} ${entry.args.join(' ')}`.trim()
  if (!confirmed) {
    return {
      allowed: false,
      agentId: entry.id,
      source: entry.source,
      preview,
      reason: 'User confirmation is required after reviewing the install command.'
    }
  }
  return {
    allowed: true,
    agentId: entry.id,
    source: entry.source,
    preview
  }
}
