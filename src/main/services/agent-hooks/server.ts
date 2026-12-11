/*
 * Loopback-only HTTP server receiving structured agent lifecycle hook events
 * (W3-A-T13, ADR 0007). Binds strictly to 127.0.0.1 on an ephemeral port,
 * authenticates every request against a per-pane 256-bit bearer token using
 * constant-time comparison, enforces a 4 KiB body cap, and validates payloads
 * with HookEventSchema before delivering to the caller.
 */

import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { type HookEvent, HookEventSchema } from './events'

const MAX_BODY_BYTES = 4096
const HOOK_PATH = '/v1/hook-event'

export type PaneHookRegistration = {
  paneId: string
  token: string
  url: string
}

export type AgentHookServer = {
  readonly port: number
  readonly url: string
  registerPane(paneId: string): PaneHookRegistration
  unregisterPane(paneId: string): void
  close(): Promise<void>
}

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function readBoundedBody(req: IncomingMessage, maxBytes: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let exceeded = false

    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > maxBytes) {
        exceeded = true
        req.destroy()
        resolve(null)
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!exceeded) resolve(Buffer.concat(chunks).toString('utf8'))
    })
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

export async function createAgentHookServer(options: {
  onEvent: (event: HookEvent) => void
}): Promise<AgentHookServer> {
  const tokens = new Map<string, string>()

  const server: Server = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== HOOK_PATH) {
      sendJson(res, 404, { error: 'not_found' })
      return
    }

    const auth = req.headers.authorization ?? ''
    if (!auth.startsWith('Bearer ')) {
      sendJson(res, 401, { error: 'missing_token' })
      return
    }
    const providedToken = auth.slice('Bearer '.length).trim()

    const rawBody = await readBoundedBody(req, MAX_BODY_BYTES)
    if (rawBody === null) {
      sendJson(res, 413, { error: 'payload_too_large' })
      return
    }

    let json: unknown
    try {
      json = JSON.parse(rawBody)
    } catch {
      sendJson(res, 400, { error: 'invalid_json' })
      return
    }

    const parsed = HookEventSchema.safeParse(json)
    if (!parsed.success) {
      sendJson(res, 400, { error: 'invalid_payload' })
      return
    }

    const expectedToken = tokens.get(parsed.data.paneId)
    if (!expectedToken || !constantTimeMatch(providedToken, expectedToken)) {
      sendJson(res, 401, { error: 'invalid_token' })
      return
    }

    options.onEvent({ ...parsed.data, at: parsed.data.at ?? Date.now() })
    sendJson(res, 202, { ok: true })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })

  const addr = server.address()
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind agent hook server to 127.0.0.1')
  }
  const url = `http://127.0.0.1:${addr.port}${HOOK_PATH}`

  return {
    port: addr.port,
    url,

    registerPane(paneId: string) {
      const token = randomBytes(32).toString('hex')
      tokens.set(paneId, token)
      return { paneId, token, url }
    },

    unregisterPane(paneId: string) {
      tokens.delete(paneId)
    },

    close() {
      tokens.clear()
      return new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()))
      })
    }
  }
}
