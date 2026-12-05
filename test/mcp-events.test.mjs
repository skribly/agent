/*
 * Milestone notifications of `skribly mcp`: the snapshot comparison, and a stdio check that a turn ending is sent as a
 * JSON-RPC notification so an outside agent does not have to poll skribly_wait_agent.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentEvents, diffEvents, intervalFromEnv, prEvents } from '../resources/cli/mcp-events.mjs'

describe('mcp events', () => {
  it('reads the poll interval from the environment', () => {
    expect(intervalFromEnv({})).toBe(2000)
    expect(intervalFromEnv({ SKRIBLY_MCP_EVENTS_MS: '80' })).toBe(80)
    expect(intervalFromEnv({ SKRIBLY_MCP_EVENTS_MS: '10' })).toBe(2000)
  })

  it('emits a turn ending and a wait, not the first sight of an agent', () => {
    const a = { id: 'a1', name: 'reviewer', status: 'working' }
    expect(agentEvents([], [{ ...a }])).toEqual([])
    expect(agentEvents([a], [{ ...a, status: 'done' }])).toEqual([
      { type: 'turn-ended', agent: { ...a, status: 'done' } }
    ])
    expect(agentEvents([a], [{ ...a, status: 'blocked' }])).toEqual([
      { type: 'waiting', agent: { ...a, status: 'blocked' } }
    ])
    expect(agentEvents([{ ...a, status: 'blocked' }], [{ ...a, status: 'blocked' }])).toEqual([])
  })

  it('emits when a pull request appears, changes, or disappears', () => {
    const pr = {
      number: 12,
      title: 'A',
      state: 'OPEN',
      url: 'https://example.com/pull/12',
      updatedAt: '1',
      project: 'app'
    }
    expect(prEvents([], [pr])).toEqual([{ type: 'pr-changed', pullRequest: pr }])
    expect(prEvents([pr], [{ ...pr, title: 'B' }])).toEqual([
      { type: 'pr-changed', pullRequest: { ...pr, title: 'B' } }
    ])
    expect(prEvents([pr], [])).toEqual([{ type: 'pr-changed', pullRequest: { ...pr, state: 'CLOSED' } }])
  })

  it('combines agent and pull request events', () => {
    const events = diffEvents(
      { agents: [{ id: 'a1', status: 'working' }], pullRequests: [] },
      {
        agents: [{ id: 'a1', status: 'idle' }],
        pullRequests: [{ number: 1, url: 'https://example.com/pull/1', state: 'OPEN' }]
      }
    )
    expect(events.map((e) => e.type)).toEqual(['turn-ended', 'pr-changed'])
  })
})

describe('skribly mcp event notifications over stdio', () => {
  it('writes a turn-ended notification after initialize, without a request id', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-mcp-events-'))
    const snapshots = [
      { agents: [{ id: 'a1', name: 'reviewer', status: 'working' }], pullRequests: [] },
      { agents: [{ id: 'a1', name: 'reviewer', status: 'done' }], pullRequests: [] }
    ]
    const server = http.createServer((req, res) => {
      let body = ''
      req.setEncoding('utf8')
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        const msg = JSON.parse(body)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        if (msg.method !== 'events.snapshot')
          return res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: msg.method } }))
        const result = snapshots.length ? snapshots.shift() : { agents: [], pullRequests: [] }
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }))
      })
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    const control = path.join(dir, 'control.json')
    fs.writeFileSync(control, JSON.stringify({ port, token: 'tok', pid: process.pid }), { mode: 0o600 })
    const child = spawn(process.execPath, [path.resolve('resources/cli/skribly.mjs'), 'mcp'], {
      env: { ...process.env, SKRIBLY_CONTROL: control, SKRIBLY_MCP_EVENTS_MS: '50' }
    })
    const lines = []
    let pending = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (data) => {
      pending += data
      const parts = pending.split('\n')
      pending = parts.pop() || ''
      for (const part of parts) if (part.trim()) lines.push(JSON.parse(part))
    })
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n')
    await viWait(() => lines.some((m) => m && m.method === 'notifications/skribly/event'), 3000)
    child.kill()
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(dir, { recursive: true, force: true })
    const note = lines.find((m) => m && m.method === 'notifications/skribly/event')
    expect(note.jsonrpc).toBe('2.0')
    expect(note.id).toBeUndefined()
    expect(note.params.type).toBe('turn-ended')
    expect(note.params.agent).toMatchObject({ id: 'a1', status: 'done' })
  })
})

function viWait(check, timeout) {
  const start = Date.now()
  return new Promise((resolve, reject) => {
    const tick = () => {
      try {
        if (check()) return resolve()
      } catch {}
      if (Date.now() - start > timeout) return reject(new Error('timed out waiting for the MCP event notification'))
      setTimeout(tick, 20)
    }
    tick()
  })
}
