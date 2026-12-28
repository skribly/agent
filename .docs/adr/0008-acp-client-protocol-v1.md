---
status: accepted
date: 2026-12-28
decision-makers: the maintainers; proposed on 2026-12-11 (agent#164), accepted on 2026-12-28
---

# Zero-dependency Agent Client Protocol (ACP) v1 stdio client

## Context and Problem Statement

W3-A-T15 asks Skribly Agent to speak the Agent Client Protocol (ACP) over stdio alongside existing PTY sessions, and to evaluate `@agentclientprotocol/sdk` (version, licence, maintenance) before deciding whether to add a dependency or keep a small hand-written client.

## SDK check (2026-12-12)

`@agentclientprotocol/sdk` (npm, repository `agentclientprotocol/typescript-sdk`): version 2.15.0, licence Apache-2.0,
last release 2026-12-11, 81 published versions, so it is maintained and its licence would pass `check-licenses`. It is
not taken for now: the Agent needs five methods of protocol version 1 over stdio, which fit in about 250 lines with no
dependency, and the SDK's frequent releases would bring a dependency update to review almost every week. The decision
is reopened when the transport costs more than that (see Reopen when).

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

### Confidence

Medium: the wire format was checked against the ACP v1 schema and a fake agent on the real framing, but not yet
against a real agent from the registry; the SDK's pace (81 versions) shows the protocol still moves.

### Reopen when

- ACP ships `protocolVersion: 2` or a feature (such as multiplexed binary streams) where maintaining the hand-written transport costs more than adopting `@agentclientprotocol/sdk`.

### Exit plan

Swap the body of `src/main/services/acp/client.ts` for `@agentclientprotocol/sdk`'s client behind the same exported
`AcpClient` and `startAcpSession`; the callers and `test/acp.test.ts` stay unchanged, and nothing on disk or in settings
depends on the hand-written transport.

### Confirmation

`test/acp.test.ts` passes: the fake agent of `test/fixtures/acp-agent.mjs` completes initialize, session/new,
session/prompt with `stopReason`, the update kinds and both permission outcomes; an unknown agent request gets
-32601, a string id is accepted, a missing command rejects instead of crashing; and the registry loader parses the
recorded copy `test/fixtures/acp-registry-2026-12-12.json`, a binary distribution included, as read-only text.
