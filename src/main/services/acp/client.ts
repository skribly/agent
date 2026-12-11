/*
 * Agent Client Protocol (ACP) stdio client for Skribly Agent (W3-A-T15).
 * Spawns an ACP-speaking agent over stdio using newline-delimited JSON-RPC 2.0, manages session
 * initialization and prompts, maps ACP session updates (messages, plan, tool calls, permission
 * requests, completion) to Skribly Agent pane states (`started`, `working`, `waiting`, `finished`,
 * `failed`), and routes permission requests through the caller's approval callback.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import readline from 'node:readline'

export type AcpPaneState = 'started' | 'working' | 'waiting' | 'finished' | 'failed'

export interface AcpPlanEntry {
  title: string
  state: 'pending' | 'doing' | 'done'
}

export interface AcpPermissionRequest {
  requestId: number | string
  sessionId: string
  tool: string
  reason: string
  args?: Record<string, unknown>
}

export type AcpPermissionDecision = 'allow' | 'deny'

export type AcpSessionEvent =
  | { type: 'state'; state: AcpPaneState }
  | { type: 'message'; text: string }
  | { type: 'plan'; steps: AcpPlanEntry[] }
  | { type: 'tool_call'; id: string; name: string; status: string }
  | { type: 'permission_requested'; request: AcpPermissionRequest }

export interface StartAcpSessionOptions {
  command: string
  args?: string[]
  cwd: string
  env?: NodeJS.ProcessEnv
  onEvent?: (event: AcpSessionEvent) => void
  onPermissionRequest: (request: AcpPermissionRequest) => Promise<AcpPermissionDecision> | AcpPermissionDecision
}

export interface AcpSessionHandle {
  readonly sessionId: string
  readonly state: () => AcpPaneState
  prompt: (text: string) => Promise<void>
  close: () => Promise<void>
}

interface JsonRpcMessage {
  jsonrpc?: string
  id?: number | string
  method?: string
  params?: Record<string, unknown>
  result?: unknown
  error?: { code: number; message: string }
}

export async function startAcpSession(options: StartAcpSessionOptions): Promise<AcpSessionHandle> {
  const child: ChildProcessWithoutNullStreams = spawn(options.command, options.args ?? [], {
    cwd: options.cwd,
    env: options.env ?? process.env,
    stdio: ['pipe', 'pipe', 'pipe']
  })

  let nextId = 1
  let currentState: AcpPaneState = 'started'
  let sessionId = ''
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>()

  const setState = (next: AcpPaneState): void => {
    if (currentState === next) return
    currentState = next
    options.onEvent?.({ type: 'state', state: next })
  }

  const writeMsg = (msg: Record<string, unknown>): void => {
    if (!child.stdin.destroyed) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`)
    }
  }

  const request = (method: string, params: Record<string, unknown>): Promise<unknown> => {
    const id = nextId
    nextId += 1
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      writeMsg({ id, method, params })
    })
  }

  const handleUpdate = (params: Record<string, unknown>): void => {
    const kind = typeof params.kind === 'string' ? params.kind : ''
    if (kind === 'agent_message_chunk' && typeof params.text === 'string') {
      setState('working')
      options.onEvent?.({ type: 'message', text: params.text })
      return
    }
    if (kind === 'plan' && Array.isArray(params.steps)) {
      setState('working')
      const steps = params.steps.filter(
        (step): step is AcpPlanEntry =>
          typeof step === 'object' &&
          step !== null &&
          typeof (step as { title?: unknown }).title === 'string' &&
          typeof (step as { state?: unknown }).state === 'string'
      )
      options.onEvent?.({ type: 'plan', steps })
      return
    }
    if ((kind === 'tool_call' || kind === 'tool_call_update') && typeof params.name === 'string') {
      setState('working')
      options.onEvent?.({
        type: 'tool_call',
        id: String(params.id ?? ''),
        name: params.name,
        status: String(params.status ?? 'running')
      })
      return
    }
    if (kind === 'session_finished') {
      setState('finished')
      return
    }
    if (kind === 'session_failed') {
      setState('failed')
    }
  }

  const rl = readline.createInterface({ input: child.stdout, terminal: false })
  rl.on('line', (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    let msg: JsonRpcMessage
    try {
      msg = JSON.parse(trimmed) as JsonRpcMessage
    } catch {
      return
    }

    if (msg.id !== undefined && msg.method === undefined) {
      const waiter = pending.get(Number(msg.id))
      if (!waiter) return
      pending.delete(Number(msg.id))
      if (msg.error) waiter.reject(new Error(msg.error.message))
      else waiter.resolve(msg.result)
      return
    }

    if (msg.method === 'session/update' && msg.params) {
      handleUpdate(msg.params)
      return
    }

    if (msg.method === 'session/request_permission' && msg.id !== undefined && msg.params) {
      const permReq: AcpPermissionRequest = {
        requestId: msg.id,
        sessionId: String(msg.params.sessionId ?? sessionId),
        tool: String(msg.params.tool ?? 'unknown'),
        reason: String(msg.params.reason ?? ''),
        args:
          typeof msg.params.args === 'object' && msg.params.args !== null
            ? (msg.params.args as Record<string, unknown>)
            : undefined
      }
      setState('waiting')
      options.onEvent?.({ type: 'permission_requested', request: permReq })
      Promise.resolve(options.onPermissionRequest(permReq))
        .then((decision) => {
          writeMsg({ id: msg.id, result: { decision } })
          setState('working')
          return decision
        })
        .catch(() => {
          writeMsg({ id: msg.id, result: { decision: 'deny' } })
          setState('working')
        })
    }
  })

  child.on('exit', (code) => {
    for (const [, waiter] of pending) {
      waiter.reject(new Error(`ACP agent exited with code ${code ?? 'null'}`))
    }
    pending.clear()
    if (currentState !== 'finished' && currentState !== 'failed') {
      setState(code === 0 ? 'finished' : 'failed')
    }
  })

  await request('initialize', { protocolVersion: '1', clientInfo: { name: 'skribly-agent', version: '1.2.0' } })
  const created = (await request('session/new', { cwd: options.cwd })) as { sessionId?: string }
  sessionId = typeof created?.sessionId === 'string' && created.sessionId ? created.sessionId : 'acp-session-1'
  options.onEvent?.({ type: 'state', state: 'started' })

  return {
    sessionId,
    state: () => currentState,
    async prompt(text: string): Promise<void> {
      setState('working')
      await request('session/prompt', { sessionId, prompt: text })
    },
    async close(): Promise<void> {
      rl.close()
      if (!child.killed) {
        child.stdin.end()
        child.kill()
      }
    }
  }
}
