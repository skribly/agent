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
   - Bind strictly to `127.0.0.1` on an ephemeral OS-assigned port (`port: 0`), **never** `0.0.0.0`, started only while at least one agent has hooks installed.
   - Authenticate every `POST /hook` request with a loopback `Host` header, no `Origin` header, a 4 KB body cap, and a random 256-bit per-install secret sent in `x-skribly-hook` (compared in constant time). The port and secret live in `agent-hooks/endpoint.json` inside the app data folder with mode `0600`; spawned panes receive `SKRIBLY_TERMINAL` so the hook script reports only when running inside a Skribly pane.
   - Validate payloads strictly (`parseHookPayload`) against the supported hook events and map them to the pane states (`working`, `blocked`, `done`) consumed by `detect.ts` (`hookVerdict`, `withHook`).
2. **Non-destructive marked hook installation (W3-A-T14):**
   - Ask for explicit user confirmation the first time hooks are installed for an agent (`claude`, `gemini`, `codex`, `cursor`).
   - Never touch configuration files of agents that are not installed.
   - Before modifying any user config file (`~/.claude/settings.json`, `~/.gemini/settings.json`, `~/.codex/hooks.json`, `~/.cursor/hooks.json`), write a mode-`0600` backup under `backups/agent-hooks/` and edit in place with `jsonc-parser`, marking Skribly's entries by the `skribly-state.mjs` command so comments and user hooks stay intact.
   - If an existing user config file is malformed (invalid JSON/JSONC), refuse to modify it and leave its bytes untouched.
   - Uninstall removes only Skribly's marked entries, restores the original file bytes cleanly, and stops the local endpoint when no agent has hooks installed.
3. **Screen-reading fallback:**
   - `detect.ts` (`hookVerdict` + `withHook`) prefers hook events per pane when present (while allowing an active approval prompt on screen to win) and falls back automatically to existing PTY screen reading whenever an agent does not emit hook events.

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
