/*
 * Fake ACP v1 stdio agent fixture for unit tests (W3-A-T15). Speaks the real ACP v1 JSON-RPC 2.0 wire format:
 * initialize (protocolVersion: 1), session/new (cwd, mcpServers), session/prompt (content blocks -> stopReason),
 * session/update (agent_message_chunk, plan, tool_call, tool_call_update), and session/request_permission (with a
 * numeric id, or a string id for "ask-permission-string"); for "ask-fs" it sends an fs/read_text_file request with a
 * string id and ends the turn once the client answers, writing the error code it got to stderr; "work-on" keeps the turn
 * open until session/cancel ends it as cancelled.
 */
import readline from 'node:readline'

const rl = readline.createInterface({ input: process.stdin })

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`)
}

let pendingPromptId = null
const activeSessionId = 'acp-sess-1'

rl.on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  let msg
  try {
    msg = JSON.parse(trimmed)
  } catch {
    return
  }

  if (msg.method === 'initialize') {
    if (msg.params?.protocolVersion !== 1 || !msg.params?.clientCapabilities) {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Invalid initialize params' } })
      return
    }
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: { protocolVersion: 1, agentCapabilities: { loadSession: false } }
    })
    return
  }

  if (msg.method === 'session/new') {
    if (typeof msg.params?.cwd !== 'string' || !Array.isArray(msg.params?.mcpServers)) {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Invalid session/new params' } })
      return
    }
    send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: activeSessionId } })
    return
  }

  if (msg.method === 'session/prompt') {
    const blocks = msg.params?.prompt
    if (!Array.isArray(blocks) || blocks.length === 0 || blocks[0]?.type !== 'text') {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Invalid session/prompt params' } })
      return
    }
    const text = String(blocks[0].text ?? '')
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: activeSessionId,
        update: {
          sessionUpdate: 'plan',
          entries: [{ content: 'Inspect files', priority: 'high', status: 'in_progress' }]
        }
      }
    })
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: activeSessionId,
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-1',
          title: 'Read README.md',
          kind: 'read',
          status: 'in_progress'
        }
      }
    })
    if (text.includes('work-on')) {
      pendingPromptId = msg.id
      return
    }
    if (text.includes('ask-fs')) {
      pendingPromptId = msg.id
      send({
        jsonrpc: '2.0',
        id: 'fs-1',
        method: 'fs/read_text_file',
        params: { sessionId: activeSessionId, path: 'x' }
      })
      return
    }
    if (text.includes('ask-permission-string')) {
      pendingPromptId = msg.id
      send({
        jsonrpc: '2.0',
        id: 'perm-1',
        method: 'session/request_permission',
        params: {
          sessionId: activeSessionId,
          toolCall: { toolCallId: 'tc-1', title: 'Run tests', kind: 'execute' },
          options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }]
        }
      })
      return
    }
    if (text.includes('ask-permission')) {
      pendingPromptId = msg.id
      send({
        jsonrpc: '2.0',
        id: 900,
        method: 'session/request_permission',
        params: {
          sessionId: activeSessionId,
          toolCall: { toolCallId: 'tc-1', title: 'Run tests', kind: 'execute' },
          options: [
            { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' }
          ]
        }
      })
      return
    }
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: activeSessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: `Echo: ${text}` }
        }
      }
    })
    send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } })
    return
  }

  if (msg.method === 'session/cancel' && pendingPromptId !== null) {
    const replyId = pendingPromptId
    pendingPromptId = null
    send({ jsonrpc: '2.0', id: replyId, result: { stopReason: 'cancelled' } })
    return
  }

  if (msg.id === 'fs-1' && pendingPromptId !== null) {
    process.stderr.write(`fake agent: fs answered ${String(msg.error?.code)}\n`)
    const replyId = pendingPromptId
    pendingPromptId = null
    send({ jsonrpc: '2.0', id: replyId, result: { stopReason: 'end_turn' } })
    return
  }

  if (msg.id === 'perm-1' && pendingPromptId !== null) {
    const replyId = pendingPromptId
    pendingPromptId = null
    const approved = msg.result?.outcome?.outcome === 'selected'
    send({ jsonrpc: '2.0', id: replyId, result: { stopReason: approved ? 'end_turn' : 'cancelled' } })
    return
  }

  if (msg.id === 900 && pendingPromptId !== null) {
    const outcome = msg.result?.outcome
    const approved = outcome?.outcome === 'selected' && outcome?.optionId === 'allow-once'
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: activeSessionId,
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'tc-1',
          status: approved ? 'completed' : 'failed'
        }
      }
    })
    const replyId = pendingPromptId
    pendingPromptId = null
    send({
      jsonrpc: '2.0',
      id: replyId,
      result: { stopReason: approved ? 'end_turn' : 'cancelled' }
    })
  }
})
