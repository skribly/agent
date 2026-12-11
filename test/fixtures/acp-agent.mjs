/*
 * Fake ACP agent over stdio used by test/acp.test.ts (W3-A-T15).
 * Speaks newline-delimited JSON-RPC 2.0: answers initialize and session/new, emits a plan,
 * tool call, permission request (waiting for the client's decision), message chunk, and
 * session_finished notification.
 */
import readline from 'node:readline'

const write = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`)

let activePromptId = null

const rl = readline.createInterface({ input: process.stdin, terminal: false })
rl.on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  const msg = JSON.parse(trimmed)

  if (msg.method === 'initialize') {
    write({ id: msg.id, result: { protocolVersion: '1', serverInfo: { name: 'fake-acp', version: '0.1.0' } } })
    return
  }

  if (msg.method === 'session/new') {
    write({ id: msg.id, result: { sessionId: 'fake-acp-1' } })
    return
  }

  if (msg.method === 'session/prompt') {
    activePromptId = msg.id
    write({
      method: 'session/update',
      params: {
        kind: 'plan',
        steps: [
          { title: 'Inspect repository', state: 'doing' },
          { title: 'Run tests', state: 'pending' }
        ]
      }
    })
    write({
      method: 'session/update',
      params: { kind: 'tool_call', id: 'tc-1', name: 'run_tests', status: 'running' }
    })
    write({
      id: 9001,
      method: 'session/request_permission',
      params: {
        sessionId: 'fake-acp-1',
        tool: 'run_tests',
        reason: 'Execute unit test suite',
        args: { command: 'npm test' }
      }
    })
    return
  }

  if (msg.id === 9001 && msg.result) {
    const decision = msg.result.decision
    write({
      method: 'session/update',
      params: { kind: 'agent_message_chunk', text: `Permission ${decision}: completed.` }
    })
    write({
      method: 'session/update',
      params: { kind: 'session_finished' }
    })
    if (activePromptId !== null) {
      write({ id: activePromptId, result: { ok: true } })
      activePromptId = null
    }
  }
})
