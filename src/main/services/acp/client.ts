/*
 * Minimal zero-dependency Agent Client Protocol (ACP) v1 stdio client for Skribly Agent (W3-A-T15, ADR 0008).
 * Speaks newline-delimited JSON-RPC 2.0 pinned to protocolVersion 1: `initialize`, `session/new`, `session/prompt`
 * (returning `stopReason`), the notification `session/cancel` that ends a turn, incoming `session/update` notifications
 * (`agent_message_chunk`, `plan`, `tool_call`, `tool_call_update`), and incoming `session/request_permission` requests
 * returning `{ outcome: { outcome: 'selected', optionId } }` or `{ outcome: { outcome: 'cancelled' } }`. Any other
 * request from the agent (for example `fs/read_text_file`) gets JSON-RPC error -32601, ids may be numbers or strings,
 * and a spawn error, an EPIPE on stdin or the process exiting rejects every pending request; stderr is read and emitted
 * as `stderr` lines so a chatty agent never blocks on a full pipe.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import readline from 'node:readline'
import { startChild } from '../../children'

export const ACP_PROTOCOL_VERSION = 1

export interface AcpClientCapabilities {
  fs?: {
    readTextFile?: boolean
    writeTextFile?: boolean
  }
  terminal?: boolean
}

export interface AcpContentBlock {
  type: 'text'
  text: string
}

export interface AcpPlanEntry {
  content: string
  priority?: 'high' | 'medium' | 'low'
  status: 'pending' | 'in_progress' | 'completed'
}

export type AcpSessionUpdatePayload =
  | { sessionUpdate: 'agent_message_chunk'; content: AcpContentBlock }
  | { sessionUpdate: 'plan'; entries: AcpPlanEntry[] }
  | { sessionUpdate: 'tool_call'; toolCallId: string; title: string; kind?: string; status?: string }
  | { sessionUpdate: 'tool_call_update'; toolCallId: string; status: string; title?: string }

export interface AcpSessionUpdateNotification {
  sessionId: string
  update: AcpSessionUpdatePayload
}

export interface AcpPermissionOption {
  optionId: string
  name: string
  kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always'
}

export interface AcpPermissionRequest {
  sessionId: string
  toolCall: {
    toolCallId: string
    title?: string
    kind?: string
  }
  options: AcpPermissionOption[]
}

export type AcpPermissionResponse =
  { outcome: { outcome: 'selected'; optionId: string } } | { outcome: { outcome: 'cancelled' } }

export type AcpStopReason = 'end_turn' | 'max_tokens' | 'max_turn_requests' | 'refusal' | 'cancelled'

export interface AcpPromptResult {
  stopReason: AcpStopReason
}

export interface AcpSessionOptions {
  command: string
  args?: string[]
  cwd: string
  env?: Record<string, string>
  windowsVerbatimArguments?: boolean
  mcpServers?: ReadonlyArray<Record<string, unknown>>
  clientCapabilities?: AcpClientCapabilities
  onPermission?: (request: AcpPermissionRequest) => Promise<AcpPermissionResponse> | AcpPermissionResponse
}

type JsonRpcId = number | string

interface JsonRpcMessage {
  jsonrpc: '2.0'
  id?: JsonRpcId
  method?: string
  params?: Record<string, unknown>
  result?: Record<string, unknown>
  error?: { code: number; message: string }
}

export const JSON_RPC_METHOD_NOT_FOUND = -32601

export class AcpClient extends EventEmitter {
  private readonly child: ChildProcessWithoutNullStreams
  private readonly pending = new Map<
    number,
    { resolve: (value: Record<string, unknown>) => void; reject: (err: Error) => void }
  >()
  private nextId = 1
  private closed = false
  private sessionId = ''

  constructor(private readonly options: AcpSessionOptions) {
    super()
    this.child = startChild(() =>
      spawn(options.command, options.args ?? [], {
        cwd: options.cwd,
        env: { ...process.env, ...options.env },
        stdio: ['pipe', 'pipe', 'pipe'],
        ...(options.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {})
      })
    )

    const rl = readline.createInterface({ input: this.child.stdout })
    rl.on('line', (line) => this.handleLine(line))

    const errors = readline.createInterface({ input: this.child.stderr })
    errors.on('line', (line) => this.emit('stderr', line))

    this.child.on('error', (error) => this.fail(new Error(`ACP process failed: ${error.message}`)))
    this.child.stdin.on('error', (error) => this.fail(new Error(`ACP stdin failed: ${error.message}`)))

    this.child.on('exit', (code, signal) => {
      this.fail(new Error(`ACP process exited (code=${String(code)}, signal=${String(signal)})`))
      this.emit('exit', { code, signal })
    })
  }

  private fail(err: Error): void {
    this.closed = true
    for (const [, waiter] of this.pending) waiter.reject(err)
    this.pending.clear()
  }

  async initialize(): Promise<Record<string, unknown>> {
    return this.request('initialize', {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientCapabilities: this.options.clientCapabilities ?? {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false
      }
    })
  }

  async newSession(): Promise<string> {
    const res = await this.request('session/new', {
      cwd: this.options.cwd,
      mcpServers: this.options.mcpServers ?? []
    })
    const id = typeof res.sessionId === 'string' ? res.sessionId : ''
    if (!id) throw new Error('ACP session/new response missing sessionId')
    this.sessionId = id
    return id
  }

  async prompt(text: string): Promise<AcpPromptResult> {
    if (!this.sessionId) throw new Error('ACP session has not been created yet')
    const res = await this.request('session/prompt', {
      sessionId: this.sessionId,
      prompt: [{ type: 'text', text }]
    })
    const stopReason = typeof res.stopReason === 'string' ? (res.stopReason as AcpStopReason) : 'end_turn'
    return { stopReason }
  }

  cancel(): void {
    if (this.closed || !this.sessionId) return
    this.send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: this.sessionId } })
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.child.kill()
  }

  private request(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (this.closed) return Promise.reject(new Error('ACP client is closed'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.send({ jsonrpc: '2.0', id, method, params })
    })
  }

  private send(message: JsonRpcMessage): void {
    if (this.child.stdin.destroyed || !this.child.stdin.writable) return
    this.child.stdin.write(`${JSON.stringify(message)}\n`)
  }

  private handleLine(line: string): void {
    const trimmed = line.trim()
    if (!trimmed) return
    let msg: JsonRpcMessage
    try {
      msg = JSON.parse(trimmed) as JsonRpcMessage
    } catch {
      return
    }

    const hasId = typeof msg.id === 'number' || typeof msg.id === 'string'

    if (hasId && !msg.method) {
      const waiter = typeof msg.id === 'number' ? this.pending.get(msg.id) : undefined
      if (!waiter || typeof msg.id !== 'number') return
      this.pending.delete(msg.id)
      if (msg.error) waiter.reject(new Error(msg.error.message))
      else waiter.resolve(msg.result ?? {})
      return
    }

    if (msg.method === 'session/update' && msg.params) {
      this.emit('update', msg.params as unknown as AcpSessionUpdateNotification)
      return
    }

    if (msg.method === 'session/request_permission' && hasId && msg.params) {
      void this.handlePermissionRequest(msg.id as JsonRpcId, msg.params as unknown as AcpPermissionRequest)
      return
    }

    if (msg.method && hasId) {
      this.send({
        jsonrpc: '2.0',
        id: msg.id,
        error: { code: JSON_RPC_METHOD_NOT_FOUND, message: `Method not found: ${msg.method}` }
      })
    }
  }

  private async handlePermissionRequest(reqId: JsonRpcId, req: AcpPermissionRequest): Promise<void> {
    try {
      const result = this.options.onPermission
        ? await this.options.onPermission(req)
        : ({ outcome: { outcome: 'cancelled' } } as const)
      this.send({ jsonrpc: '2.0', id: reqId, result: result as unknown as Record<string, unknown> })
    } catch {
      this.send({
        jsonrpc: '2.0',
        id: reqId,
        result: { outcome: { outcome: 'cancelled' } }
      })
    }
  }
}

export async function startAcpSession(options: AcpSessionOptions): Promise<{ client: AcpClient; sessionId: string }> {
  const client = new AcpClient(options)
  await client.initialize()
  const sessionId = await client.newSession()
  return { client, sessionId }
}
