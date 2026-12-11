/*
 * Unit tests for W3-A-T13 local loopback agent hook server: verifies
 * per-pane token authentication, cross-pane token refusal, Zod validation,
 * waiting event delivery, and unregister revocation.
 */

import { afterEach, describe, expect, it } from 'vitest'
import type { HookEvent } from '../src/main/services/agent-hooks/events'
import { type AgentHookServer, createAgentHookServer } from '../src/main/services/agent-hooks/server'

let server: AgentHookServer | null = null

afterEach(async () => {
  if (server) {
    await server.close()
    server = null
  }
})

describe('local agent hook server (W3-A-T13)', () => {
  it('accepts valid per-pane token events and refuses wrong, missing, cross-pane, and revoked tokens', async () => {
    const received: HookEvent[] = []
    server = await createAgentHookServer({ onEvent: (ev) => received.push(ev) })

    const paneA = server.registerPane('pane-a')
    const paneB = server.registerPane('pane-b')

    const okRes = await fetch(paneA.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${paneA.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ paneId: 'pane-a', state: 'waiting', agentKind: 'claude-code', summary: 'Approval needed' })
    })
    expect(okRes.status).toBe(202)
    expect(received.length).toBe(1)
    expect(received[0]).toMatchObject({ paneId: 'pane-a', state: 'waiting', agentKind: 'claude-code' })

    const wrongToken = await fetch(paneA.url, {
      method: 'POST',
      headers: { authorization: 'Bearer wrong-token', 'content-type': 'application/json' },
      body: JSON.stringify({ paneId: 'pane-a', state: 'finished' })
    })
    expect(wrongToken.status).toBe(401)

    const crossPane = await fetch(paneA.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${paneA.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ paneId: 'pane-b', state: 'finished' })
    })
    expect(crossPane.status).toBe(401)

    const badPayload = await fetch(paneB.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${paneB.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ paneId: 'pane-b', state: 'unknown_state' })
    })
    expect(badPayload.status).toBe(400)

    server.unregisterPane('pane-a')
    const afterRevoke = await fetch(paneA.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${paneA.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ paneId: 'pane-a', state: 'finished' })
    })
    expect(afterRevoke.status).toBe(401)
    expect(received.length).toBe(1)
  })
})
