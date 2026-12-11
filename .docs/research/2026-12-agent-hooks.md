# Agent State Reporting Hooks & ACP Research (2026-12-11)

Research note for W3-A-T12 ("How each agent reports its state"). Checked on 2026-12-11 across the four primary coding agents supported by Skribly Agent.

## Summary matrix

| Agent           | Config file                                                          | `started`            | `working`                                                 | `waiting` (person needed)                 | `finished` / `failed`       | ACP support                                  |
| --------------- | -------------------------------------------------------------------- | -------------------- | --------------------------------------------------------- | ----------------------------------------- | --------------------------- | -------------------------------------------- |
| **Claude Code** | `~/.claude/settings.json` / `.claude/settings.json`                  | `SessionStart`       | `PreToolUse` / `PostToolUse`                              | `Notification` (permission / idle prompt) | `Stop` (turn finished)      | Via wrapper / bridge                         |
| **Codex CLI**   | `~/.codex/config.toml` (`[hooks]` / `notify`) or `.codex/hooks.json` | `SessionStart`       | `PreToolUse` / `PostToolUse`                              | `PermissionRequest` / `notify`            | `Stop` / `notify`           | Experimental / stdio                         |
| **Gemini CLI**  | `~/.gemini/settings.json` / `.gemini/settings.json` (`hooks`)        | `SessionStart`       | `BeforeTool` / `AfterTool`                                | `Notification` / `BeforeTool`             | `AfterAgent` / `SessionEnd` | Supported (`--experimental-acp` / ACP stdio) |
| **Cursor**      | `~/.cursor/hooks.json` / `.cursor/hooks.json` (`"version": 1`)       | `beforeSubmitPrompt` | `beforeShellExecution`, `beforeReadFile`, `afterFileEdit` | `beforeShellExecution` (`ask`)            | `stop`                      | Not native                                   |

## Per-agent details and sources

### 1. Claude Code

- Supports deterministic command and HTTP hooks configured under `"hooks"` in `settings.json`.
- Relevant events: `PreToolUse` (fires before each tool call, exit code `2` blocks), `Notification` (fires when Claude needs user attention or permission), and `Stop` (fires when Claude finishes a turn).
- Receives structured JSON on `stdin` with session context.
- Source (checked 2026-12-11): https://docs.anthropic.com/en/docs/claude-code/hooks

### 2. OpenAI Codex CLI

- Supports lifecycle hooks via `hooks.json` or `[hooks]` / `notify` in `config.toml` under `~/.codex/` or `.codex/`.
- Relevant events: `SessionStart`, `PreToolUse`, `PostToolUse`, `PermissionRequest`, `Stop`, and the `notify` command hook for turn-completion alerts.
- Enforces per-hook review/trust for local repo hooks; exit code `2` blocks an action.
- Source (checked 2026-12-11): https://github.com/openai/codex

### 3. Gemini CLI

- Supports hooks configured under `"hooks"` in `settings.json` (and bundled via extensions).
- Receives JSON on `stdin`, returns JSON on `stdout`; exit code `2` blocks with `stderr` reason; status inspectable via `/hooks panel`.
- Relevant events: `BeforeTool`, `AfterTool`, `Notification`, `SessionStart`, `SessionEnd`.
- Source (checked 2026-12-11): https://github.com/google-gemini/gemini-cli

### 4. Cursor

- Supports project (`.cursor/hooks.json`) and global (`~/.cursor/hooks.json`) hooks with `"version": 1` and camelCase event names (`beforeSubmitPrompt`, `beforeShellExecution`, `beforeReadFile`, `afterFileEdit`, `stop`).
- Fail-open by default unless `failClosed: true` is specified; exit code `2` blocks.
- Source (checked 2026-12-11): https://docs.cursor.com/context/hooks

### 5. Agent Client Protocol (ACP)

- Open JSON-RPC over stdio protocol for structured agent turns, tool calls, plans, and permission prompts without terminal screen scraping.
- Source (checked 2026-12-11): https://agentclientprotocol.com/

## Gaps and fallback

- Not every agent version exposes a dedicated `failed` event; non-zero PTY exit codes and existing screen-reading heuristics (`src/main/services/attention.ts` and `detect.ts`) remain the automatic fallback whenever no hook or ACP event arrives for a pane.
