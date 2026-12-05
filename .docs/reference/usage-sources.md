# Usage sources

What the [usage board](../how-to/usage-board.md) reads, and what each agent leaves in its files. Checked on 2026-11-11 on
one machine; where an agent was not installed there, it says so. Only the names of fields and aggregate counts were
looked at, never the content of a conversation.

← [Documentation index](../README.md)

## Read

| Agent       | Files                                                                        | What is counted                                                                                                                                                                                                                                                                                               |
| ----------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code | `.jsonl` under `<CLAUDE_CONFIG_DIR or ~/.claude>/projects`, at any depth     | `message.usage` of each reply: input, output, cache creation (write; `cache_creation.ephemeral_1h_input_tokens` is the part for the 1 hour cache) and cache read; `message.model`; `cwd`. One count per message id across all files, the line with the most output wins. `<synthetic>` messages are skipped.  |
| Codex       | `.jsonl` under `<CODEX_HOME or ~/.codex>/sessions` and `archived_sessions`   | `payload.info.total_token_usage` of `token_count` events. These are running totals, so the difference between two totals goes to the day of the later event. `cached_input_tokens` is part of `input_tokens` and is split out as cache read. `session_meta` and `turn_context` give the folder and the model. |
| Copilot CLI | `events.jsonl` under `<COPILOT_HOME or ~/.copilot>/session-state/<session>/` | `data.usage` of each `session.usage_record` event: `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `model`. One count per event id. `session.start` gives the folder (`data.context.cwd`).                                                                                              |

Notes from the check:

- **Copilot CLI input contains its cache counts.** In one session the per request `inputTokens` added up to 522,395, and
  the `session.shutdown` totals of the same file are input 27, cache read 456,381 and cache write 65,987, which add up to
  the same number. The board therefore shows input as `inputTokens - cacheReadTokens - cacheWriteTokens`. The output
  total (7,986) matched the sum of `outputTokens`. `reasoningTokens` is not added to it. The `cost` field is the
  premium request multiplier of the request (GitHub's Copilot SDK documentation defines it so), not money; its sum is the
  number of premium requests that [Usage cost](../how-to/usage-cost.md) uses.
- **Codex has a `cache_write_input_tokens` field** in its totals. It was 0 in all 850 occurrences in 31 session files on
  that machine, so it is not counted. If a later Codex version starts to fill it, its relation to `input_tokens` has to be
  checked before it is counted.
- Every other source is read on `mtime` of the file: a file not touched in the period is not opened.

## No data

| Agent                                                                              | Result                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cursor Agent                                                                       | Checked, installed. `~/.cursor/chats/*/*/store.db` (blobs with the conversation), `~/.cursor/projects/*/agent-transcripts/*.jsonl` and `~/.cursor/ai-tracking/ai-code-tracking.db` (a model name per code hash) hold no token counts. Row: "No data".           |
| Gemini CLI, OpenCode, Aider, Amp, Factory Droid, Qwen Code, Goose, Crush, Kimi CLI | Not checked: not installed on the machine where the board was written. Row: "No data", with the statement "Not checked". To add one, read its session files on a machine where it is installed, record what the fields are here and add a source with fixtures. |

Not an agent of the list, and not read: Continue (`~/.continue`) and the editors' own chat panels.
