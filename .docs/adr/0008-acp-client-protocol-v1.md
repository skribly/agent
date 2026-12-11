---
status: proposed
date: 2026-12-11
decision-makers: repository owner
---

# Zero-dependency Agent Client Protocol (ACP) v1 stdio client

## Context and Problem Statement

W3-A-T15 asks Skribly Agent to speak the Agent Client Protocol (ACP) over stdio alongside existing PTY sessions, and to evaluate `@agentclientprotocol/sdk` (version, licence, maintenance) before deciding whether to add a dependency or keep a small hand-written client.

## Decision Outcome

Keep a small, zero-dependency JSON-RPC 2.0 stdio client in `src/main/services/acp/client.ts` pinned explicitly to **ACP `protocolVersion: 1`**:

- `initialize`: sends `{ protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }`.
- `session/new`: sends `{ cwd, mcpServers }` and reads `{ sessionId }`.
- `session/prompt`: sends `{ sessionId, prompt: [{ type: 'text', text }] }` and ends the turn when the response returns `{ stopReason }` (`end_turn`, `max_tokens`, `cancelled`, etc.).
- `session/update`: handles `{ sessionId, update: { sessionUpdate: 'agent_message_chunk' | 'plan' | 'tool_call' | 'tool_call_update', ... } }`.
- `session/request_permission`: receives `{ sessionId, toolCall, options }` and replies `{ outcome: { outcome: 'selected', optionId } }` or `{ outcome: { outcome: 'cancelled' } }`.
- Registry entries from `https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json` are validated strictly and shown with install instructions as **read-only text only** (never executed automatically).

## Consequences

- **Good:** Zero new runtime dependency surface or licence risk (`check-licenses` unchanged); full control over process spawning, line-framed JSON-RPC parsing, and permission denial by default.
- **Bad:** Protocol updates beyond `protocolVersion: 1` must be adopted explicitly in `client.ts`.

### Reopen when

- ACP ships `protocolVersion: 2` or a feature (such as multiplexed binary streams) where maintaining the hand-written transport costs more than adopting `@agentclientprotocol/sdk`.
