/*
 * ACP Registry loader (W3-A-T16): fetches the official Agent Client Protocol registry JSON through netFetch
 * (honouring the "no network calls" privacy switch), validates entries, and exposes install instructions strictly as
 * read-only display text — never as executable commands: `npx` and `uvx` packages with their arguments, and for a
 * `binary` distribution only the platforms it ships for (the archive is never downloaded). Because a person may
 * paste the text into a shell, a package name must be a plain npm name (optionally `@version`) or a PyPI name
 * (optionally `==version`), every argument is limited to letters, digits and `._=:/@+-`, every token is shell-quoted,
 * `npx -- <package>` keeps the arguments away from npx's own options, and an argument that is one of uv's run
 * options (`--from`, `--with`, `--index`, ...) drops the entry's install text. The test parses a trimmed,
 * dated copy of the real registry (`test/fixtures/acp-registry-2026-12-12.json`). Besides the read-only text, an npx or
 * uvx entry carries the package install command the Settings page runs only after the person's confirmation:
 * `npm install -g <package>` or `uv tool install <package>`, built from the same validated package name; a binary
 * distribution has none, because its archive is never downloaded. The end-to-end check of an unpackaged build may name
 * a registry file in SKRIBLY_E2E_ACP_REGISTRY instead of the network; a packaged app ignores it.
 */
import type { AcpRegistryEntry } from '@shared/acp-registry'
import { readFileSync } from 'node:fs'
import { netFetch } from '../network'

export const ACP_REGISTRY_URL = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json'

export interface AcpRegistryAgent {
  id: string
  name: string
  version: string
  description: string
  repository?: string
  installCommandText?: string
  installCommand?: string
}

function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:'
  } catch {
    return false
  }
}

const SAFE_ARG = /^[A-Za-z0-9._=:/@+-]+$/
const NPX_PACKAGE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?:@[0-9A-Za-z][0-9A-Za-z.+-]*)?$/
const UVX_PACKAGE = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:==[0-9A-Za-z][0-9A-Za-z.+-]*)?$/
const UV_RUN_OPTIONS = new Set([
  '--from',
  '--with',
  '--with-editable',
  '--with-requirements',
  '--python',
  '-p',
  '--index',
  '--index-url',
  '-i',
  '--extra-index-url',
  '--find-links',
  '-f',
  '--directory',
  '--project',
  '--config-file',
  '--env-file'
])

const shellWord = (value: string): string =>
  /^[A-Za-z0-9._=:/@+-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`

function argsOf(args: unknown, refused: (arg: string) => boolean = () => false): string[] | null {
  if (args === undefined) return []
  if (!Array.isArray(args)) return null
  const ok = args.every((arg) => typeof arg === 'string' && SAFE_ARG.test(arg) && !refused(arg))
  return ok ? (args as string[]) : null
}

const refusedByUv = (arg: string): boolean => UV_RUN_OPTIONS.has(arg.split('=')[0] ?? arg)

function formatInstallText(distribution: unknown): string | undefined {
  if (!distribution || typeof distribution !== 'object') return undefined
  const dist = distribution as Record<string, unknown>
  const npx = dist.npx as { package?: unknown; args?: unknown } | undefined
  if (npx && typeof npx.package === 'string' && NPX_PACKAGE.test(npx.package)) {
    const args = argsOf(npx.args)
    if (args !== null) return ['npx', '--', npx.package, ...args].map(shellWord).join(' ')
  }
  const uvx = dist.uvx as { package?: unknown; args?: unknown } | undefined
  if (uvx && typeof uvx.package === 'string' && UVX_PACKAGE.test(uvx.package)) {
    const args = argsOf(uvx.args, refusedByUv)
    if (args !== null) return ['uvx', uvx.package, ...args].map(shellWord).join(' ')
  }
  const binary = dist.binary
  if (binary && typeof binary === 'object' && !Array.isArray(binary)) {
    const platforms = Object.keys(binary).filter((platform) => /^[a-z0-9_-]{1,32}$/.test(platform))
    if (platforms.length) return `binary release archive (${platforms.join(', ')})`
  }
  return undefined
}

function installCommandOf(distribution: unknown): string | undefined {
  if (!distribution || typeof distribution !== 'object') return undefined
  const dist = distribution as Record<string, unknown>
  const npx = dist.npx as { package?: unknown; args?: unknown } | undefined
  if (npx && typeof npx.package === 'string' && NPX_PACKAGE.test(npx.package)) {
    if (argsOf(npx.args) !== null) return ['npm', 'install', '-g', npx.package].map(shellWord).join(' ')
  }
  const uvx = dist.uvx as { package?: unknown; args?: unknown } | undefined
  if (uvx && typeof uvx.package === 'string' && UVX_PACKAGE.test(uvx.package)) {
    if (argsOf(uvx.args, refusedByUv) !== null) return ['uv', 'tool', 'install', uvx.package].map(shellWord).join(' ')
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
    const installCommand = installCommandOf(rec.distribution)
    out.push({
      id: rec.id,
      name: rec.name.trim(),
      version: typeof rec.version === 'string' ? rec.version : '0.0.0',
      description: typeof rec.description === 'string' ? rec.description.trim() : '',
      ...(isSafeHttpsUrl(rec.repository) ? { repository: rec.repository } : {}),
      ...(installCommandText ? { installCommandText } : {}),
      ...(installCommand ? { installCommand } : {})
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

let cached: { at: number; agents: AcpRegistryAgent[] } | undefined

export async function acpRegistryAgents(refresh = false): Promise<AcpRegistryAgent[]> {
  const standIn = process.defaultApp ? process.env.SKRIBLY_E2E_ACP_REGISTRY : undefined
  if (standIn) return parseAcpRegistry(JSON.parse(readFileSync(standIn, 'utf8')) as unknown)
  if (!refresh && cached && Date.now() - cached.at < 10 * 60_000) return cached.agents
  const agents = await fetchAcpRegistry()
  cached = { at: Date.now(), agents }
  return agents
}

export function acpRegistryEntries(agents: AcpRegistryAgent[]): AcpRegistryEntry[] {
  return agents.map((agent) => {
    const entry: AcpRegistryEntry = {
      id: agent.id,
      name: agent.name,
      version: agent.version,
      description: agent.description
    }
    if (agent.repository) entry.repository = agent.repository
    if (agent.installCommandText) entry.installCommandText = agent.installCommandText
    if (agent.installCommand) entry.installCommand = agent.installCommand
    return entry
  })
}
