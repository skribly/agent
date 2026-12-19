/*
 * ACP Registry loader (W3-A-T16): fetches the official Agent Client Protocol registry JSON through netFetch
 * (honouring the "no network calls" privacy switch), validates entries, and exposes install instructions strictly as
 * read-only display text — never as executable commands: `npx` and `uvx` packages with their arguments, and for a
 * `binary` distribution only the platforms it ships for (the archive is never downloaded). Because a person may
 * paste the text into a shell, a package name must be a plain npm name (optionally `@version`) or a PyPI name
 * (optionally `==version`), every argument is limited to letters, digits and `._=:/@+-`, every token is shell-quoted,
 * `npx -- <package>` keeps the arguments away from npx's own options, and an argument that is one of uv's run
 * options (`--from`, `--with`, `--index`, ...) drops the entry's install text. The test parses a trimmed,
 * dated copy of the real registry (`test/fixtures/acp-registry-2026-12-12.json`). Besides the install text, each entry can carry a
 * launch spec built only from the same validated tokens (npx or uvx with the package and its arguments, or for a
 * binary distribution the program name of this platform's `cmd`), so a pane can start the agent as a process
 * without a shell; the distribution's env is kept only for plain names and values. An npx or uvx entry also carries
 * the package install command the Settings page runs only after the person's confirmation: `npm install -g <package>`
 * or `uv tool install <package>`, built from the same validated package name; a binary distribution has none, because
 * its archive is never downloaded. The end-to-end check of an unpackaged build may name a registry file in
 * SKRIBLY_E2E_ACP_REGISTRY instead of the network; a packaged app ignores it. An id that repeats is ignored after its
 * first entry, and the entries the Settings page was last served are kept by id, so an install runs only the command
 * from that list and never one from a later fetch.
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
  launch?: AcpLaunch
}

export interface AcpLaunch {
  command: string
  args: string[]
  env?: Record<string, string>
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

const ENV_NAME = /^[A-Z_][A-Z0-9_]{0,63}$/
const PROGRAM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

function envOf(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const out: Record<string, string> = {}
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (ENV_NAME.test(key) && typeof v === 'string' && SAFE_ARG.test(v)) out[key] = v
  }
  return Object.keys(out).length ? out : undefined
}

export function registryPlatform(platform: string = process.platform, arch: string = process.arch): string {
  const os = platform === 'win32' ? 'windows' : platform
  const cpu = arch === 'x64' ? 'x86_64' : arch === 'arm64' ? 'aarch64' : arch
  return os + '-' + cpu
}

function launchOf(distribution: unknown, platform: string): AcpLaunch | undefined {
  if (!distribution || typeof distribution !== 'object') return undefined
  const dist = distribution as Record<string, unknown>
  const npx = dist.npx as { package?: unknown; args?: unknown; env?: unknown } | undefined
  if (npx && typeof npx.package === 'string' && NPX_PACKAGE.test(npx.package)) {
    const args = argsOf(npx.args)
    if (args !== null) {
      const env = envOf(npx.env)
      return { command: 'npx', args: ['--yes', '--', npx.package, ...args], ...(env ? { env } : {}) }
    }
  }
  const uvx = dist.uvx as { package?: unknown; args?: unknown; env?: unknown } | undefined
  if (uvx && typeof uvx.package === 'string' && UVX_PACKAGE.test(uvx.package)) {
    const args = argsOf(uvx.args, refusedByUv)
    if (args !== null) {
      const env = envOf(uvx.env)
      return { command: 'uvx', args: [uvx.package, ...args], ...(env ? { env } : {}) }
    }
  }
  const binary = dist.binary
  if (binary && typeof binary === 'object' && !Array.isArray(binary)) {
    const entry = (binary as Record<string, unknown>)[platform] as
      { cmd?: unknown; args?: unknown; env?: unknown } | undefined
    if (entry && typeof entry.cmd === 'string') {
      const program = entry.cmd.replace(/^\.\//, '').replace(/\.exe$/i, '')
      const args = argsOf(entry.args)
      if (PROGRAM.test(program) && args !== null) {
        const env = envOf(entry.env)
        return { command: program, args, ...(env ? { env } : {}) }
      }
    }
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

export function parseAcpRegistry(raw: unknown, platform: string = registryPlatform()): AcpRegistryAgent[] {
  if (!raw || typeof raw !== 'object') return []
  const list = (raw as { agents?: unknown }).agents
  if (!Array.isArray(list)) return []
  const out: AcpRegistryAgent[] = []
  const seen = new Set<string>()
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (typeof rec.id !== 'string' || !/^[a-z0-9._-]{1,64}$/i.test(rec.id)) continue
    if (seen.has(rec.id)) continue
    if (typeof rec.name !== 'string' || !rec.name.trim()) continue
    seen.add(rec.id)
    const installCommandText = formatInstallText(rec.distribution)
    const installCommand = installCommandOf(rec.distribution)
    out.push({
      id: rec.id,
      name: rec.name.trim(),
      version: typeof rec.version === 'string' ? rec.version : '0.0.0',
      description: typeof rec.description === 'string' ? rec.description.trim() : '',
      ...(isSafeHttpsUrl(rec.repository) ? { repository: rec.repository } : {}),
      ...(installCommandText ? { installCommandText } : {}),
      ...(installCommand ? { installCommand } : {}),
      ...(launchOf(rec.distribution, platform) ? { launch: launchOf(rec.distribution, platform) } : {})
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

let listed = new Map<string, AcpRegistryAgent>()

export function rememberListed(agents: AcpRegistryAgent[]): AcpRegistryEntry[] {
  listed = new Map(agents.map((agent) => [agent.id, agent]))
  return acpRegistryEntries(agents)
}

export async function acpRegistryList(refresh = false): Promise<AcpRegistryEntry[]> {
  return rememberListed(await acpRegistryAgents(refresh))
}

export function acpListedAgent(id: string): AcpRegistryAgent | undefined {
  return listed.get(id)
}
