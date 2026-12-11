/*
 * Safe defaults for an MCP server the app writes into an agent's configuration. A value typed as a reference to an
 * environment variable (`$NAME`, `${NAME}`, `${env:NAME}`) under its own name becomes an `envVars` entry, and
 * `Authorization: Bearer $NAME` becomes `bearerTokenEnv`, so each agent gets the reference in its own syntax and Codex
 * gets `env_vars` instead of a literal. A literal value under a secret-like name (token, secret, password, api key,
 * auth, credential, cookie) is refused for the project scope, whose file sits in the repository, and noted for the
 * person's own files. A remote server must use https unless it runs on this machine, and an `npx`, `bunx`, `pnpx` or
 * `uvx` package without a version is noted, because each start then fetches whatever is newest.
 *
 * Gemini CLI has a switch (`trust`) that lets a server's tools run without asking; agentSafeguards writes `trust: false`
 * into every Gemini entry the app adds so a server starts by asking for each tool. Cursor controls tool auto-approval in
 * its own settings UI rather than `mcp.json`, so no invented key is written for Cursor. canAutoApproveUnattended is the
 * rule an unattended session applies to a tool before it may skip the question: only a tool that says it reads
 * (`readOnlyHint: true`) and does not say it destroys (`destructiveHint` not true); a tool with no annotations always asks.
 */
import type { McpSpec, PluginScope } from '@shared/types'

export const SECRET_NAME = /(token|secret|password|passwd|api[_-]?key|apikey|auth|credential|private[_-]?key|cookie)/i
const REFERENCE = /^\$(?:\{(?:env:)?([A-Za-z_]\w*)\}|([A-Za-z_]\w*))$/
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i
const RUNNERS = new Set(['npx', 'bunx', 'pnpx', 'uvx'])

const referenceName = (value: string): string | undefined => {
  const match = REFERENCE.exec(value.trim())
  return match ? match[1] || match[2] : undefined
}

export interface McpToolHints {
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean }
}

export const canAutoApproveUnattended = (tool: McpToolHints): boolean =>
  tool.annotations?.readOnlyHint === true && tool.annotations.destructiveHint !== true

export function agentSafeguards(agent: string): Record<string, unknown> {
  if (agent === 'gemini') return { trust: false }
  return {}
}

export const looksLikeSecret = (name: string, value: string): boolean =>
  SECRET_NAME.test(name) && value.trim().length >= 8 && !value.includes('${') && !referenceName(value)

function secretRule(name: string, scope: PluginScope, notes: string[]): void {
  if (scope === 'project')
    throw new Error(
      `Wartość ${name} wygląda na sekret, a ten zakres zapisuje plik w projekcie. Zapisz ją w zmiennej środowiskowej i wpisz jej nazwę jako $NAZWA.`
    )
  notes.push(
    `Uwaga: ${name} zapisano jawnie w pliku ustawień. Bezpieczniej trzymać tę wartość w zmiennej środowiskowej.`
  )
}

export function safeMcpSpec(input: McpSpec, scope: PluginScope): { spec: McpSpec; notes: string[] } {
  const notes: string[] = []
  const envVars = new Set(input.envVars ?? [])
  const spec: McpSpec = { ...input }
  if (spec.transport === 'stdio') {
    const env: Record<string, string> = {}
    for (const [name, value] of Object.entries(spec.env ?? {})) {
      if (referenceName(value) === name) envVars.add(name)
      else {
        if (looksLikeSecret(name, value)) secretRule(name, scope, notes)
        env[name] = value
      }
    }
    spec.env = env
    const pkg = (spec.args ?? []).find((a) => !a.startsWith('-'))
    if (RUNNERS.has(spec.command?.trim() ?? '') && pkg && !/^(@[^/]+\/)?[^@]+@\d/.test(pkg))
      notes.push(`Uwaga: ${pkg} nie ma przypiętej wersji, więc każde uruchomienie pobiera najnowszą.`)
  } else {
    const url = new URL(spec.url ?? '')
    if (url.protocol === 'http:' && !LOCAL_HOST.test(url.hostname))
      throw new Error('Serwer zdalny wymaga adresu https. Zwykłe http jest dozwolone tylko dla tego komputera.')
    const headers: Record<string, string> = {}
    for (const [name, value] of Object.entries(spec.headers ?? {})) {
      const bearer = /^authorization$/i.test(name) ? /^Bearer\s+(.+)$/i.exec(value.trim())?.[1] : undefined
      const ref = bearer ? referenceName(bearer) : undefined
      if (ref && !spec.bearerTokenEnv) spec.bearerTokenEnv = ref
      else {
        if (looksLikeSecret(name, bearer ?? value)) secretRule(name, scope, notes)
        headers[name] = value
      }
    }
    spec.headers = headers
  }
  if (envVars.size) spec.envVars = [...envVars]
  return { spec, notes }
}
