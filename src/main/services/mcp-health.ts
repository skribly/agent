/*
 * The health check of the MCP servers that the agents have configured, and the copy of one server entry from one
 * agent to another.
 *
 * A test starts the server the way its agent would (the command of the entry, or its address), does the first
 * handshake (initialize, then tools/list), stops it and reports how long the answer took and which tools came back,
 * or why it did not. It runs only for one server and only when the user asks for that server: mcpPlan() gives the
 * text the user sees first, and nothing in this file starts by itself. Every run has a time limit, and a program that
 * was started is always stopped, with its whole process group. A server with a remote address is not contacted while
 * the network switch of the privacy sheet is on ('mcp-test'). The values of environment variables and headers, and the
 * secret-looking parts of arguments and addresses, are masked in everything that leaves this file, and are cut out of
 * error text too; nothing is logged. The copy writes exactly one entry into the file of the other agent after the
 * user has seen it, never replaces an entry, keeps a dated backup of the file and refuses a file it cannot parse.
 * The files of the agents are located by services/integrations.ts.
 * ${VAR}, ${env:VAR} and ${VAR:-fallback} are expanded as the agents write them. A server of the user own file may read the
 * environment of the app; a server of a project file may read only the variables its own entry declares, so a cloned
 * repository cannot put ${SECRET} into an address or a header. Secret values never reach the screen or a message.
 * Codex has no ${VAR} syntax: a value that is only a reference becomes env_vars or bearer_token_env_var.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { McpAgent, McpCopyOpts, McpCopyPreview, McpPlan, McpServer, McpSpec, McpTestResult } from '@shared/types'
import {
  codexFile,
  codexSection,
  dig,
  home,
  jsonSources,
  mcpConfig,
  projectPath,
  readFile,
  writeFile,
  type Json
} from './integrations'
import { netFetch, networkBlocked } from './network'
import { startChild } from '../children'
import { which, windowsCommand } from '../env'

const TIMEOUT_MS = 20_000
const MAX_LINE = 1_000_000
const PROTOCOL = '2025-06-18'
const MASK = '•••'
const SECRET_WORD = /token|secret|key|passw|auth|bearer|credential|cookie/i

export interface McpEntry {
  command?: string
  args: string[]
  env: Record<string, string>
  url?: string
  type?: string
  headers: Record<string, string>
}

const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const pairs = (v: unknown): Record<string, string> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Json).map(([k, x]) => [k, String(x)]))
    : {}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const tomlStrings = (raw: string): string[] =>
  [...raw.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map((m) =>
    m[1] !== undefined ? m[1].replace(/\\(["\\])/g, '$1') : m[2]
  )

const CONFIG_LINE_END = new Set(['\n', '\r', '\u2028', '\u2029'])

const withoutConfigComment = (value: string): string => {
  let lastEnd = value.length - 1
  while (lastEnd >= 0 && !CONFIG_LINE_END.has(value[lastEnd] ?? '')) lastEnd -= 1
  let at = 0
  while (at < value.length) {
    if (!/\s/.test(value[at] ?? '')) {
      at += 1
      continue
    }
    const start = at
    while (at < value.length && /\s/.test(value[at] ?? '')) at += 1
    if (at > lastEnd && value[at] === '#') return value.slice(0, start)
  }
  return value
}

export function parseCodexEntry(source: string, name: string): McpEntry | undefined {
  const head = new RegExp(`^mcp_servers\\.(?:"${escapeRe(name)}"|${escapeRe(name)})(?:\\.(env|http_headers))?$`)
  let part: 'main' | 'env' | 'headers' | undefined
  let found = false
  const main: Record<string, string[]> = {}
  const env: Record<string, string> = {}
  const headers: Record<string, string> = {}
  for (const line of source.split(/\r?\n/)) {
    const header = /^\s*\[(.+?)\]\s*(#.*)?$/.exec(line)
    if (header) {
      const m = head.exec(header[1].trim())
      part = m ? (m[1] === 'env' ? 'env' : m[1] === 'http_headers' ? 'headers' : 'main') : undefined
      found ||= Boolean(m)
      continue
    }
    const kv = /^\s*("[^"]+"|[\w.-]+)\s*=\s*(\S[\s\S]*)$/.exec(line)
    if (!part || !kv) continue
    kv[2] = kv[2].trimEnd()
    const key = kv[1].replace(/^"|"$/g, '')
    const values = tomlStrings(kv[2])
    if (part === 'env') env[key] = values[0] ?? ''
    else if (part === 'headers') headers[key] = values[0] ?? ''
    else if (kv[2].startsWith('{')) {
      for (let i = 0; i + 1 < values.length; i += 2) (key === 'http_headers' ? headers : env)[values[i]] = values[i + 1]
    } else main[key] = kv[2].startsWith('[') ? values : [values[0] ?? withoutConfigComment(kv[2])]
  }
  if (!found) return undefined
  for (const v of main.env_vars || []) env[v] ??= `\${${v}}`
  const bearer = main.bearer_token_env_var?.[0]
  if (bearer) headers.Authorization = `Bearer \${${bearer}}`
  return { command: main.command?.[0], args: main.args || [], env, url: main.url?.[0], headers }
}

export function entryOf(config: Json): McpEntry {
  return {
    command: text(config.command),
    args: strings(config.args),
    env: pairs(config.env),
    url: text(config.url) || text(config.httpUrl) || text(config.serverUrl),
    type: text(config.type) || (config.httpUrl ? 'http' : undefined),
    headers: pairs(config.headers)
  }
}

export function readEntry(server: McpServer, cwd?: string): McpEntry | undefined {
  if (server.agent === 'codex') {
    try {
      return parseCodexEntry(fs.readFileSync(server.file, 'utf8'), server.name)
    } catch {
      return undefined
    }
  }
  const src = jsonSources(cwd).find(
    (s) => s.agent === server.agent && s.scope === server.scope && s.file === server.file
  )
  const config = src ? dig(readFile<Json>(src.file, {}), src.at)?.[server.name] : undefined
  return config && typeof config === 'object' ? entryOf(config as Json) : undefined
}

type Lookup = (name: string) => string | undefined

const expand = (value: string, lookup: Lookup): string =>
  value.replace(/\$\{(?:env:)?(\w+)(?::-([^}]*))?\}/g, (_all, name: string, fallback?: string) => {
    const v = lookup(name)
    return v !== undefined && v !== '' ? v : (fallback ?? '')
  })

const lookupFor = (e: McpEntry, scope?: string): Lookup =>
  scope === 'project' ? (name) => e.env[name] : (name) => process.env[name]

export const expandEntry = (e: McpEntry, scope?: string): McpEntry => {
  const lookup = lookupFor(e, scope)
  const one = (v: string) => expand(v, lookup)
  const all = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, one(v)]))
  return {
    ...e,
    command: e.command && one(e.command),
    args: e.args.map(one),
    env: all(e.env),
    url: e.url && one(e.url),
    headers: all(e.headers)
  }
}

function secretsOf(e: McpEntry): string[] {
  const out = [...Object.values(e.env), ...Object.values(e.headers)]
  for (const h of Object.values(e.headers)) out.push(h.replace(/^\s*(?:bearer|basic)\s+/i, ''))
  try {
    if (e.url) {
      const u = new URL(e.url)
      out.push(u.password, ...u.searchParams.values())
    }
  } catch {}
  return [...new Set(out.map((s) => s.trim()).filter((s) => s.length >= 4))].toSorted((a, b) => b.length - a.length)
}

export const scrub = (message: string, secrets: string[]): string =>
  secrets.reduce((acc, s) => acc.split(s).join(MASK), message)

export function maskUrl(url: string): string {
  try {
    const u = new URL(url)
    if (u.username || u.password) {
      u.username = u.username ? MASK : ''
      u.password = u.password ? MASK : ''
    }
    for (const [key, value] of Array.from(u.searchParams.entries()))
      if (!/^\$\{(?:env:)?\w+\}$/.test(value)) u.searchParams.set(key, MASK)
    return decodeURIComponent(u.toString())
  } catch {
    return url
  }
}

export function maskArgs(args: string[]): string[] {
  let after = false
  return args.map((arg) => {
    const eq = /^(--?[\w-]+)=(.*)$/.exec(arg)
    if (eq) {
      after = false
      return SECRET_WORD.test(eq[1]) ? `${eq[1]}=${MASK}` : arg
    }
    if (after) {
      after = false
      return MASK
    }
    after = /^--?[\w-]+$/.test(arg) && SECRET_WORD.test(arg)
    return arg
  })
}

const quote = (s: string) => (/^[\w@%+=:,./•-]+$/.test(s) ? s : JSON.stringify(s))

export function mcpPlan(opts: { server: McpServer; projectId?: string }): McpPlan {
  const { server } = opts
  const cwd = projectPath(opts.projectId)
  const entry = readEntry(server, cwd)
  const plan: McpPlan = { envNames: [], headerNames: [] }
  if (!server.enabled) return { ...plan, blocked: 'disabled' }
  if (!entry || (!entry.command && !entry.url)) return { ...plan, blocked: 'missing' }
  plan.envNames = Object.keys(entry.env)
  plan.headerNames = Object.keys(entry.headers)
  if (entry.url) {
    const url = expand(entry.url, lookupFor(entry, server.scope))
    plan.url = maskUrl(entry.url)
    if (networkBlocked('mcp-test', url)) plan.blocked = 'network-off'
    return plan
  }
  plan.command = [entry.command, ...maskArgs(entry.args)].map((s) => quote(s || '')).join(' ')
  plan.cwd = cwd || home
  return plan
}

class Failure extends Error {
  constructor(
    readonly reason: NonNullable<McpTestResult['reason']>,
    message: string
  ) {
    super(message)
  }
}

interface Rpc {
  request(method: string, params: Json): Promise<Json>
  notify(method: string, params?: Json): Promise<void>
}

async function handshake(rpc: Rpc, started: number): Promise<Omit<McpTestResult, 'ok'>> {
  const init = await rpc.request('initialize', {
    protocolVersion: PROTOCOL,
    capabilities: {},
    clientInfo: { name: 'skribly-agent', version: '1' }
  })
  const ms = Date.now() - started
  await rpc.notify('notifications/initialized')
  const tools: string[] = []
  const listPage = async (page: number, cursor?: string): Promise<void> => {
    if (page >= 10) return
    const list = await rpc.request('tools/list', cursor ? { cursor } : {})
    for (const t of Array.isArray(list.tools) ? (list.tools as Json[]) : [])
      if (typeof t.name === 'string') tools.push(t.name)
    const next = text(list.nextCursor)
    if (next) await listPage(page + 1, next)
  }
  await listPage(0)
  const info = (init.serverInfo || {}) as Json
  return { ms, tools, serverName: text(info.name), serverVersion: text(info.version) }
}

const resultOf = (rpcMessage: Json): Json => {
  if (rpcMessage.error) {
    const e = rpcMessage.error as Json
    throw new Failure('error', `server error: ${text(e.message) || JSON.stringify(e)}`)
  }
  return (rpcMessage.result || {}) as Json
}

function signalTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid) return
  try {
    if (process.platform === 'win32') child.kill(signal)
    else process.kill(-child.pid, signal)
  } catch {}
}

function killTree(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null || !child.pid) return resolve()
    const signal = (s: NodeJS.Signals) => signalTree(child, s)
    const hard = setTimeout(() => signal('SIGKILL'), 1500)
    const done = setTimeout(resolve, 3000)
    child.once('exit', () => {
      clearTimeout(hard)
      clearTimeout(done)
      resolve()
    })
    signal('SIGTERM')
  })
}

async function probeCommand(e: McpEntry, cwd: string, timeoutMs: number): Promise<McpTestResult> {
  const secrets = secretsOf(e)
  const started = Date.now()
  let child: ChildProcess | undefined
  let stderr = ''
  let garbage = 0
  const pending = new Map<number, { ok: (m: Json) => void; fail: (f: Failure) => void }>()
  const failAll = (f: Failure) => {
    for (const p of Array.from(pending.values())) p.fail(f)
    pending.clear()
  }
  try {
    const program = process.platform === 'win32' ? which(e.command || '') || e.command || '' : e.command || ''
    const command = windowsCommand(program, e.args)
    child = startChild<ChildProcess>(
      () =>
        spawn(command.file, command.args, {
          cwd,
          env: { ...process.env, ...e.env },
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',
          windowsVerbatimArguments: command.windowsVerbatimArguments,
          windowsHide: true
        }),
      (c) => signalTree(c, 'SIGKILL')
    )
    const proc = child
    const tail = () => scrub(stderr.trim().split('\n').slice(-3).join(' · ').slice(-300), secrets)
    proc.stderr?.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)))
    proc.stdin?.on('error', () => undefined)
    proc.on('error', (err: NodeJS.ErrnoException) =>
      failAll(
        err.code === 'ENOENT'
          ? new Failure('not-found', e.command || '')
          : new Failure('error', scrub(err.message, secrets))
      )
    )
    proc.on('close', (code, signal) => {
      failAll(
        garbage
          ? new Failure('garbage', '')
          : new Failure('exit', `${signal ? `signal ${signal}` : `exit code ${code}`}${tail() ? `: ${tail()}` : ''}`)
      )
    })
    let buffer = ''
    proc.stdout?.on('data', (d: Buffer) => {
      buffer += d.toString()
      let nl: number
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
        if (!line) continue
        try {
          const m = JSON.parse(line) as Json
          const wait = typeof m.id === 'number' ? pending.get(m.id) : undefined
          if (wait && m.jsonrpc === '2.0') {
            pending.delete(m.id as number)
            wait.ok(m)
          } else if (!m.method) garbage++
        } catch {
          garbage++
        }
        if (garbage >= 2) failAll(new Failure('garbage', ''))
      }
      if (buffer.length > MAX_LINE) {
        garbage++
        buffer = ''
      }
    })
    let id = 0
    const send = (m: Json) => proc.stdin?.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
    const rpc: Rpc = {
      request: (method, params) =>
        new Promise((ok, fail) => {
          const n = ++id
          pending.set(n, { ok: (m) => ok(resultOf(m)), fail })
          send({ id: n, method, params })
        }),
      notify: async (method, params) => void send({ method, ...(params ? { params } : {}) })
    }
    const limit = new Promise<never>((_ok, fail) =>
      setTimeout(() => fail(garbage ? new Failure('garbage', '') : new Failure('timeout', tail())), timeoutMs).unref()
    )
    return { ok: true, ...(await Promise.race([handshake(rpc, started), limit])) }
  } catch (err) {
    const f = err instanceof Failure ? err : new Failure('error', scrub((err as Error).message, secrets))
    return { ok: false, ms: Date.now() - started, tools: [], detail: scrub(f.message, secrets), reason: f.reason }
  } finally {
    pending.clear()
    if (child) await killTree(child)
  }
}

async function* events(response: Response): AsyncGenerator<{ event: string; data: string }> {
  if (!response.body) return
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const value of response.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(value, { stream: true })
    if (buffer.length > MAX_LINE * 4) throw new Failure('garbage', 'response too large')
    let cut: RegExpExecArray | null
    while ((cut = /\r?\n\r?\n/.exec(buffer))) {
      const block = buffer.slice(0, cut.index)
      buffer = buffer.slice(cut.index + cut[0].length)
      let event = 'message'
      const data: string[] = []
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
      }
      if (data.length) yield { event, data: data.join('\n') }
    }
  }
}

const parseMessage = (raw: string): Json => {
  try {
    const m = JSON.parse(raw) as Json
    if (m && typeof m === 'object') return m
  } catch {}
  throw new Failure('garbage', '')
}

const httpFailure = (status: number): Failure =>
  new Failure(status === 401 || status === 403 ? 'auth' : 'error', `HTTP ${status}`)

async function probeStreamable(e: McpEntry, signal: AbortSignal, started: number): Promise<McpTestResult> {
  const url = e.url || ''
  let session: string | undefined
  let nextId = 0
  const post = (body: Json) =>
    netFetch('mcp-test', url, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': PROTOCOL,
        ...e.headers,
        ...(session ? { 'mcp-session-id': session } : {})
      },
      body: JSON.stringify({ jsonrpc: '2.0', ...body })
    })
  const rpc: Rpc = {
    async request(method, params) {
      const n = ++nextId
      const response = await post({ id: n, method, params })
      if (!response.ok) throw httpFailure(response.status)
      session ||= response.headers.get('mcp-session-id') || undefined
      if (!(response.headers.get('content-type') || '').includes('text/event-stream'))
        return resultOf(parseMessage(await response.text()))
      for await (const ev of events(response)) {
        const m = parseMessage(ev.data)
        if (m.id === n) return resultOf(m)
      }
      throw new Failure('error', 'connection closed without an answer')
    },
    async notify(method) {
      const response = await post({ method })
      await response.arrayBuffer().catch(() => undefined)
    }
  }
  try {
    return { ok: true, ...(await handshake(rpc, started)) }
  } finally {
    if (session)
      await netFetch('mcp-test', url, {
        method: 'DELETE',
        headers: { ...e.headers, 'mcp-session-id': session },
        signal: AbortSignal.timeout(2000)
      }).catch(() => undefined)
  }
}

async function probeLegacySse(e: McpEntry, signal: AbortSignal, started: number): Promise<McpTestResult> {
  const url = e.url || ''
  const stream = await netFetch('mcp-test', url, { signal, headers: { accept: 'text/event-stream', ...e.headers } })
  if (!stream.ok) throw httpFailure(stream.status)
  const iterator = events(stream)
  const waiting = new Map<number, (m: Json) => void>()
  let endpoint: string | undefined
  let ready: (() => void) | undefined
  const opened = new Promise<void>((r) => {
    ready = r
  })
  let broken: Failure | undefined
  const pump = (async () => {
    try {
      for await (const ev of iterator) {
        if (ev.event === 'endpoint') {
          endpoint = ev.data.trim()
          ready?.()
        } else {
          const m = parseMessage(ev.data)
          if (typeof m.id === 'number') waiting.get(m.id)?.(m)
        }
      }
      broken = new Failure('error', 'event stream closed')
    } catch (err) {
      broken = err instanceof Failure ? err : new Failure('error', (err as Error).message)
    }
    ready?.()
    for (const w of waiting.values()) w({ error: { message: broken?.message } })
  })()
  try {
    await opened
    if (!endpoint) throw broken || new Failure('error', 'no endpoint event')
    const target = new URL(endpoint, url)
    if (target.origin !== new URL(url).origin) throw new Failure('error', 'endpoint on another host, not called')
    let nextId = 0
    const post = (body: Json) =>
      netFetch('mcp-test', target, {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', ...e.headers },
        body: JSON.stringify({ jsonrpc: '2.0', ...body })
      })
    const rpc: Rpc = {
      async request(method, params) {
        const n = ++nextId
        const answer = new Promise<Json>((r) => waiting.set(n, r))
        const response = await post({ id: n, method, params })
        if (!response.ok) throw httpFailure(response.status)
        await response.arrayBuffer().catch(() => undefined)
        return resultOf(await answer)
      },
      async notify(method) {
        await (await post({ method })).arrayBuffer().catch(() => undefined)
      }
    }
    return { ok: true, ...(await handshake(rpc, started)) }
  } finally {
    await iterator.return(undefined).catch(() => undefined)
    await pump.catch(() => undefined)
  }
}

async function probeUrl(e: McpEntry, timeoutMs: number): Promise<McpTestResult> {
  const secrets = secretsOf(e)
  const started = Date.now()
  const control = new AbortController()
  const timer = setTimeout(() => control.abort(), timeoutMs)
  try {
    try {
      return await probeStreamable(e, control.signal, started)
    } catch (err) {
      const legacy = e.type === 'sse' && err instanceof Failure && /HTTP (400|404|405)/.test(err.message)
      if (!legacy) throw err
      return await probeLegacySse(e, control.signal, Date.now())
    }
  } catch (err) {
    const timedOut = control.signal.aborted
    const f = err instanceof Failure ? err : new Failure('error', scrub((err as Error).message, secrets))
    return {
      ok: false,
      ms: Date.now() - started,
      tools: [],
      detail: timedOut ? '' : scrub(f.message, secrets),
      reason: timedOut ? 'timeout' : f.reason
    }
  } finally {
    clearTimeout(timer)
  }
}

const none = (reason: NonNullable<McpTestResult['reason']>): McpTestResult => ({
  ok: false,
  ms: 0,
  tools: [],
  reason
})

const running = new Map<string, Promise<McpTestResult>>()

export async function mcpTest(opts: {
  server: McpServer
  projectId?: string
  timeoutMs?: number
}): Promise<McpTestResult> {
  const plan = mcpPlan(opts)
  if (plan.blocked) return none(plan.blocked)
  const cwd = projectPath(opts.projectId)
  const entry = readEntry(opts.server, cwd)
  if (!entry) return none('missing')
  const key = `${opts.server.agent}|${opts.server.scope}|${opts.server.file}|${opts.server.name}`
  const live = running.get(key)
  if (live) return live
  const limit = opts.timeoutMs ?? TIMEOUT_MS
  const resolved = expandEntry(entry, opts.server.scope)
  const job = (resolved.url ? probeUrl(resolved, limit) : probeCommand(resolved, plan.cwd || home, limit)).finally(() =>
    running.delete(key)
  )
  running.set(key, job)
  return job
}

const REF = /^\$\{(?:env:)?(\w+)\}$/
const refIn = (agent: McpAgent, name: string) => (agent === 'cursor' ? `\${env:${name}}` : `\${${name}}`)
const keepRefs = (agent: McpAgent, value: string) =>
  value.replace(/\$\{(?:env:)?(\w+)(:-[^}]*)?\}/g, (all, name: string, fallback?: string) =>
    fallback ? all : refIn(agent, name)
  )

function specOf(from: McpServer, to: McpAgent, e: McpEntry): McpSpec {
  if (!e.url)
    return {
      name: from.name,
      transport: 'stdio',
      command: e.command,
      args: e.args,
      env: Object.fromEntries(Object.entries(e.env).map(([k, v]) => [k, keepRefs(to, v)]))
    }
  const transport: McpSpec['transport'] =
    e.type === 'sse'
      ? 'sse'
      : e.type === 'http' || e.type === 'streamable-http'
        ? 'http'
        : from.agent === 'gemini'
          ? 'sse'
          : 'http'
  return {
    name: from.name,
    transport,
    url: e.url,
    headers: Object.fromEntries(Object.entries(e.headers).map(([k, v]) => [k, keepRefs(to, v)]))
  }
}

function forCodex(spec: McpSpec): McpSpec {
  const out: McpSpec = { ...spec }
  if (spec.env) {
    const envVars: string[] = []
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(spec.env)) {
      const ref = REF.exec(v)
      if (ref && ref[1] === k) envVars.push(k)
      else env[k] = v
    }
    out.env = env
    out.envVars = envVars
  }
  if (spec.headers) {
    const headers: Record<string, string> = {}
    for (const [k, v] of Object.entries(spec.headers)) {
      const bearer = /^Bearer \$\{(?:env:)?(\w+)\}$/.exec(v)
      if (k.toLowerCase() === 'authorization' && bearer) out.bearerTokenEnv = bearer[1]
      else headers[k] = v
    }
    out.headers = headers
  }
  return out
}

const maskValues = (o?: Record<string, string>) =>
  o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, /\$\{[^}]+\}/.test(v) ? v : MASK]))

function destination(opts: McpCopyOpts, cwd?: string): { file: string; at?: string[] } {
  if (opts.toAgent === 'codex') {
    if (opts.toScope !== 'user') throw new Error('Codex trzyma serwery tylko w pliku użytkownika.')
    return { file: codexFile() }
  }
  if (opts.toScope !== 'user' && !cwd) throw new Error('Wybierz projekt — ten zakres zapisuje plik w jego katalogu.')
  const src = jsonSources(cwd).find((s) => s.agent === opts.toAgent && s.scope === opts.toScope)
  if (!src) throw new Error('Ten agent nie ma takiego zakresu konfiguracji.')
  return { file: src.file, at: src.at }
}

function prepare(opts: McpCopyOpts) {
  const cwd = projectPath(opts.projectId)
  const { server } = opts
  const entry = readEntry(server, cwd)
  if (!entry) throw new Error('Konfiguracja tego serwera zniknęła z pliku.')
  const to = destination(opts, cwd)
  if (to.file === server.file && opts.toAgent === server.agent && opts.toScope === server.scope)
    throw new Error('To ten sam wpis — wybierz innego agenta albo zakres.')
  const raw = specOf(server, opts.toAgent, entry)
  const spec = opts.toAgent === 'codex' ? forCodex(raw) : raw
  const exists =
    opts.toAgent === 'codex'
      ? Boolean(fs.existsSync(to.file) && parseCodexEntry(fs.readFileSync(to.file, 'utf8'), server.name))
      : Boolean(to.at && dig(readFile<Json>(to.file, {}), to.at)?.[server.name])
  const safe: McpSpec = { ...spec, env: maskValues(spec.env), headers: maskValues(spec.headers) }
  const shown =
    opts.toAgent === 'codex'
      ? codexSection(safe).trimEnd()
      : JSON.stringify({ [server.name]: mcpConfig(opts.toAgent, safe) }, null, 2)
  return { to, spec, exists, shown }
}

export function mcpCopyPreview(opts: McpCopyOpts): McpCopyPreview {
  const { to, exists, shown } = prepare(opts)
  return { file: to.file, entry: shown, exists, backup: `${to.file}.skribly-backup-<data>` }
}

const freeBackup = (file: string): string => {
  const base = `${file}.skribly-backup-${stamp()}`
  let name = base
  for (let n = 2; fs.existsSync(name); n++) name = `${base}-${n}`
  return name
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')

export function mcpCopyApply(opts: McpCopyOpts): { file: string; backup?: string } {
  const { to, spec, exists } = prepare(opts)
  if (exists) throw new Error('Ten agent ma już serwer o tej nazwie w tym zakresie. Nic nie zmieniono.')
  const present = fs.existsSync(to.file)
  let data: Json = {}
  let body = ''
  if (present) {
    body = fs.readFileSync(to.file, 'utf8')
    if (to.at) {
      try {
        data = JSON.parse(body || '{}') as Json
      } catch {
        throw new Error('Plik konfiguracji nie jest poprawnym JSON-em, więc go nie zmieniam.')
      }
    }
  }
  let backup = ''
  if (present) {
    backup = freeBackup(to.file)
    fs.copyFileSync(to.file, backup, fs.constants.COPYFILE_EXCL)
    fs.chmodSync(backup, 0o600)
  }
  if (to.at) {
    let node = data
    for (const part of to.at) node = (node[part] ??= {}) as Json
    node[opts.server.name] = mcpConfig(opts.toAgent, spec)
    writeFile(to.file, data)
  } else {
    fs.mkdirSync(path.dirname(to.file), { recursive: true })
    fs.writeFileSync(to.file, `${body.trimEnd()}${body.trim() ? '\n\n' : ''}${codexSection(spec)}`)
  }
  return { file: to.file, ...(backup ? { backup } : {}) }
}
