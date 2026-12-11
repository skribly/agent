/*
 * ACP Registry loader (W3-A-T16): fetches the official Agent Client Protocol registry JSON through netFetch
 * (honouring the "no network calls" privacy switch), validates entries, and exposes install instructions strictly as
 * read-only display text — never as executable commands.
 */
import { netFetch } from '../network'

export const ACP_REGISTRY_URL = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json'

export interface AcpRegistryAgent {
  id: string
  name: string
  version: string
  description: string
  repository?: string
  installCommandText?: string
}

export const RECORDED_ACP_REGISTRY_FIXTURE = {
  version: '1.0.0',
  agents: [
    {
      id: 'claude-acp',
      name: 'Claude Code (ACP)',
      version: '0.1.0',
      description: 'Claude Code exposed over Agent Client Protocol v1',
      repository: 'https://github.com/zed-industries/claude-code-acp',
      distribution: {
        npx: {
          package: '@zed-industries/claude-code-acp'
        }
      }
    }
  ]
} as const

function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function formatInstallText(distribution: unknown): string | undefined {
  if (!distribution || typeof distribution !== 'object') return undefined
  const dist = distribution as Record<string, unknown>
  const npx = dist.npx as { package?: unknown } | undefined
  if (npx && typeof npx.package === 'string' && /^[@A-Za-z0-9._/-]+$/.test(npx.package)) {
    return `npx ${npx.package}`
  }
  const uvx = dist.uvx as { package?: unknown } | undefined
  if (uvx && typeof uvx.package === 'string' && /^[A-Za-z0-9._-]+$/.test(uvx.package)) {
    return `uvx ${uvx.package}`
  }
  return undefined
}

export function parseAcpRegistry(raw: unknown): AcpRegistryAgent[] {
  if (!raw || typeof raw !== 'object') return []
  const list = (raw as { agents?: unknown }).agents
  if (!Array.isArray(list)) return []
  const out: AcpRegistryAgent[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (typeof rec.id !== 'string' || !/^[a-z0-9._-]{1,64}$/i.test(rec.id)) continue
    if (typeof rec.name !== 'string' || !rec.name.trim()) continue
    const installCommandText = formatInstallText(rec.distribution)
    out.push({
      id: rec.id,
      name: rec.name.trim(),
      version: typeof rec.version === 'string' ? rec.version : '0.0.0',
      description: typeof rec.description === 'string' ? rec.description.trim() : '',
      ...(isSafeHttpsUrl(rec.repository) ? { repository: rec.repository } : {}),
      ...(installCommandText ? { installCommandText } : {})
    })
  }
  return out
}

export async function fetchAcpRegistry(
  transport?: (input: string | URL, init?: RequestInit) => Promise<Response>
): Promise<AcpRegistryAgent[]> {
  const res = await netFetch('acp-registry', ACP_REGISTRY_URL, { headers: { accept: 'application/json' } }, transport)
  if (!res.ok) throw new Error(`ACP registry HTTP ${res.status}`)
  const data = (await res.json()) as unknown
  return parseAcpRegistry(data)
}
