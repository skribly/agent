---
status: proposed
date: 2026-12-11
decision-makers: repository owner
---

# Local hook endpoint and non-destructive hook installation for agent state reporting

## Context and Problem Statement

Skribly Agent currently infers pane states (`working`, `waiting`, `finished`, `failed`) by scraping PTY terminal output (`src/main/services/detect.ts`, `attention.ts`). Screen reading is brittle across agent UI updates and locales. All four primary agents (Claude Code, Codex, Gemini CLI, Cursor) now expose lifecycle hooks (`.docs/research/2026-12-agent-hooks.md`). How should Skribly Agent receive structured state events safely without breaking users' existing agent configuration files?

## Decision Outcome

1. **Local loopback-only endpoint (W3-A-T13):**
   - Bind strictly to `127.0.0.1` on an ephemeral OS-assigned port (`port: 0`), **never** `0.0.0.0`.
   - Authenticate every `POST /v1/hook-event` request with a random 256-bit per-session bearer token passed only via the spawned pane's environment (`SKRIBLY_HOOK_URL`, `SKRIBLY_HOOK_TOKEN`, `SKRIBLY_PANE_ID`). Requests with a missing or mismatched token are refused with HTTP `401` using constant-time comparison.
   - Validate payloads with Zod against the W3-A-T01 `state` enum (`started`, `working`, `waiting`, `finished`, `failed`), optional `agentKind` (`claude-code`, `codex`, `gemini`, `cursor`, `other`), and optional `summary` (capped at 512 bytes).
2. **Non-destructive marked hook installation (W3-A-T14):**
   - Ask for explicit user confirmation the first time a hook is installed for an agent.
   - Never touch configuration files of agents that are not installed.
   - Before modifying any user config file (`settings.json`, `config.toml`, `hooks.json`), write a timestamped backup in Skribly Agent's data folder and insert only a clearly marked Skribly hook entry (`skribly-agent-state-hook`).
   - If an existing user config file is malformed (invalid JSON/TOML), leave it untouched and show a clear warning.
   - Uninstall removes only the marked entry and restores the original file bytes cleanly.
3. **Screen-reading fallback:**
   - `attention.ts` prefers hook / ACP events per pane when present and falls back automatically to existing PTY screen reading whenever an agent does not emit hook events.

## Consequences

- **Good:** Deterministic `waiting` and `finished` transitions independent of terminal theme, width, or agent CLI formatting; zero network exposure outside loopback.
- **Bad:** Each agent's hook config schema must be maintained and tested with fixture homes.

### Confidence

High for Claude Code, Gemini CLI, and Cursor; medium for Codex `hooks.json` schema stability as Codex evolves.

### Reopen when

- An agent deprecates its current hook config format or adopts native ACP by default.
- A sandboxed agent runtime cannot reach `127.0.0.1` and requires a Unix domain socket under the Agent's data folder instead.

### Exit plan

Uninstall removes all marked hook blocks cleanly and `attention.ts` falls back seamlessly to PTY screen reading with zero loss of functionality.

### Confirmation

W3-A-T13 (`src/main/services/agent-hooks` tests: wrong token refused, `waiting` event drives pane state, fallback works) and W3-A-T14 (idempotent install, byte-for-byte uninstall, malformed file left untouched) passing on all four fixture homes.
