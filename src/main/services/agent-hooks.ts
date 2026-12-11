/*
 * The IO of agent state from hooks (shared/agent-hooks.ts holds the events, the payload and the settings edit).
 *
 * - Endpoint: an HTTP server on 127.0.0.1 with a random port, started only while the hooks are installed. It takes
 *   only POST /hook with a loopback Host header, no Origin header, a body of at most 4 KB and the per-install secret
 *   in x-skribly-hook, compared in constant time. The secret is made once and kept with the port in
 *   agent-hooks/endpoint.json of the data folder, readable by its owner only; the hook script reads it there.
 * - Claude Code: installing, only after the person confirms in Settings, copies resources/hooks/skribly-state.mjs to
 *   agent-hooks/ and adds one entry per event to the `hooks` key of Claude Code's settings.json. The first change is
 *   preceded by a copy in backups/agent-hooks, readable by its owner only. The file is edited in place with
 *   jsonc-parser, so comments, formatting and the person's own hooks stay; removing takes out exactly Skribly's entries,
 *   deletes the script and endpoint.json and stops the server.
 * At start the script is copied again, so an update of the app reaches it. Every path comes from the environment argument, so tests run on temporary folders.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { applyEdits, modify } from 'jsonc-parser'
import {
  HOOK_BODY_MAX,
  HOOK_SCRIPT,
  claudeHooksStatus,
  hookState,
  parseHookPayload,
  withClaudeHooks,
  withoutClaudeHooks,
  type AgentHooksState,
  type HookState
} from '@shared/agent-hooks'
import { agentFile, formatting, parseConfig, writeText, type GuardEnv } from './agent-guard'

export type HooksEnv = Pick<GuardEnv, 'home' | 'env' | 'dataDir' | 'hooksSource' | 'now' | 'nodeAvailable'>
export type OnHookState = (terminal: string, state: HookState) => void

export const hooksFolder = (g: Pick<HooksEnv, 'dataDir'>): string => path.join(g.dataDir, 'agent-hooks')
export const hookBase = (g: Pick<HooksEnv, 'dataDir'>): string => `node "${path.join(hooksFolder(g), HOOK_SCRIPT)}"`
const endpointFile = (g: Pick<HooksEnv, 'dataDir'>): string => path.join(hooksFolder(g), 'endpoint.json')

let server: http.Server | undefined
let secret = ''

const readText = (file: string): string | undefined => {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

function claudeHooksNow(g: HooksEnv): unknown {
  const file = agentFile('claude', g)
  const text = readText(file)
  return text === undefined ? undefined : parseConfig(text, file).hooks
}

export function hooksState(g: HooksEnv): AgentHooksState {
  let claude: AgentHooksState['claude'] = 'none'
  try {
    claude = claudeHooksStatus(claudeHooksNow(g), hookBase(g))
  } catch {
    claude = 'none'
  }
  return {
    claude,
    settingsFile: agentFile('claude', g),
    nodeAvailable: g.nodeAvailable(),
    listening: Boolean(server?.listening)
  }
}

function storedSecret(g: HooksEnv): string {
  try {
    const value = JSON.parse(readText(endpointFile(g)) ?? '') as { secret?: unknown }
    if (typeof value.secret === 'string' && /^[0-9a-f]{64}$/.test(value.secret)) return value.secret
  } catch {}
  return randomBytes(32).toString('hex')
}

const sameSecret = (given: unknown): boolean => {
  if (typeof given !== 'string' || !secret) return false
  const a = Buffer.from(given)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function handleHookRequest(req: http.IncomingMessage, res: http.ServerResponse, onState: OnHookState): void {
  const end = (code: number) => {
    res.writeHead(code)
    res.end()
  }
  const host = String(req.headers.host || '')
  if (!/^127\.0\.0\.1(:\d+)?$/.test(host) || req.headers.origin) return end(403)
  if (req.method !== 'POST' || req.url !== '/hook') return end(404)
  if (!sameSecret(req.headers['x-skribly-hook'])) return end(403)
  let size = 0
  const chunks: Buffer[] = []
  req.on('data', (chunk: Buffer) => {
    size += chunk.length
    if (size > HOOK_BODY_MAX) {
      end(413)
      req.destroy()
    } else chunks.push(chunk)
  })
  req.on('end', () => {
    if (size > HOOK_BODY_MAX) return
    let payload
    try {
      payload = parseHookPayload(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    } catch {
      payload = undefined
    }
    if (!payload) return end(400)
    const state = hookState(payload.event, payload.kind)
    if (state) onState(payload.terminal, state)
    end(204)
  })
}

export async function startHookEndpoint(g: HooksEnv, onState: OnHookState): Promise<number> {
  if (server?.listening) return (server.address() as { port: number }).port
  secret = storedSecret(g)
  const next = http.createServer((req, res) => handleHookRequest(req, res, onState))
  await new Promise<void>((resolve, reject) => {
    next.once('error', reject)
    next.listen(0, '127.0.0.1', () => resolve())
  })
  server = next
  const port = (next.address() as { port: number }).port
  fs.mkdirSync(hooksFolder(g), { recursive: true })
  fs.writeFileSync(endpointFile(g), `${JSON.stringify({ port, secret })}\n`, { mode: 0o600 })
  fs.chmodSync(endpointFile(g), 0o600)
  return port
}

export async function stopHookEndpoint(): Promise<void> {
  const current = server
  server = undefined
  secret = ''
  if (current) await new Promise<void>((resolve) => current.close(() => resolve()))
}

function setHooks(file: string, value: unknown): void {
  const source = readText(file) ?? ''
  const text = source.trim() ? source : '{}\n'
  const next = applyEdits(text, modify(text, ['hooks'], value, { formattingOptions: formatting(text) }))
  writeText(file, next.endsWith('\n') ? next : `${next}\n`)
}

function backup(g: HooksEnv, file: string): void {
  const dir = path.join(g.dataDir, 'backups', 'agent-hooks')
  if (!fs.existsSync(file) || fs.existsSync(dir)) return
  fs.mkdirSync(dir, { recursive: true })
  const target = path.join(dir, `claude-${g.now().toISOString().replace(/[:.]/g, '-')}.json`)
  fs.copyFileSync(fs.realpathSync(file), target)
  fs.chmodSync(target, 0o600)
}

function placeScript(g: HooksEnv): void {
  fs.mkdirSync(hooksFolder(g), { recursive: true })
  fs.copyFileSync(path.join(g.hooksSource, HOOK_SCRIPT), path.join(hooksFolder(g), HOOK_SCRIPT))
}

export async function installClaudeHooks(g: HooksEnv, onState: OnHookState): Promise<AgentHooksState> {
  if (!g.nodeAvailable()) throw new Error('Brak polecenia node w PATH, a hooki Claude Code bez niego nie zadziałają.')
  const file = agentFile('claude', g)
  const hooks = claudeHooksNow(g)
  placeScript(g)
  await startHookEndpoint(g, onState)
  if (claudeHooksStatus(hooks, hookBase(g)) !== 'installed') {
    backup(g, file)
    setHooks(file, withClaudeHooks(hooks, hookBase(g)))
  }
  return hooksState(g)
}

export async function removeClaudeHooks(g: HooksEnv): Promise<AgentHooksState> {
  const file = agentFile('claude', g)
  const hooks = claudeHooksNow(g)
  if (claudeHooksStatus(hooks, hookBase(g)) !== 'none') setHooks(file, withoutClaudeHooks(hooks))
  await stopHookEndpoint()
  for (const name of [HOOK_SCRIPT, 'endpoint.json']) fs.rmSync(path.join(hooksFolder(g), name), { force: true })
  try {
    fs.rmdirSync(hooksFolder(g))
  } catch {}
  return hooksState(g)
}

export async function resumeHookEndpoint(g: HooksEnv, onState: OnHookState): Promise<void> {
  if (hooksState(g).claude === 'none') return
  placeScript(g)
  await startHookEndpoint(g, onState)
}
