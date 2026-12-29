# Claude: plugins, MCP and Claude Design

The **Plugins & MCP** view (no number shortcut: `⌘1` to `⌘9` stay with the first nine views) has these tabs: Claude Code plugins from the Anthropic directory, MCP servers of
Claude, Codex, Cursor and Gemini in one place (with a toggle that doesn't destroy the configuration), and a bridge
from Claude Design to code. A further **Extensions** tab holds your own prompts, rules, skills, MCP servers and commands
per agent or technology ([Extensions](extensions.md)).

← [Documentation index](../README.md)

## Claude plugins

Skribly uses `claude plugin …`, so Claude Code itself takes care of the file format and locking.

| Action           | Command underneath                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| list             | `claude plugin list --json --available` (result cached for 10 minutes; **Refresh** forces a reload) |
| enable / disable | `claude plugin enable                                                                               | disable <name@marketplace> --scope <scope> --json` |
| install          | `claude plugin install <id> --scope <scope> --json`                                                 |
| uninstall        | `claude plugin uninstall <id> --scope <scope> --json`                                               |

You choose the scope with the **Install and enable for:** switch:

| In the interface  | Scope     | Settings file                                            |
| ----------------- | --------- | -------------------------------------------------------- |
| everywhere        | `user`    | `~/.claude/settings.json`                                |
| project (repo)    | `project` | `<project>/.claude/settings.json` (shared with the team) |
| project (just me) | `local`   | `<project>/.claude/settings.local.json`                  |

Without the Claude Code CLI (the "without Claude Code CLI" badge), the directory comes from the local copy
`~/.claude/plugins/plugin-directory-cache-v2.json`, and the toggle changes the `enabledPlugins` key in the settings
file. Installing and uninstalling require the CLI.

The **Available** list has filters **Recommended** (e.g. frontend-design, Figma, Canva, superpowers,
pr-review-toolkit, code-review, security-guidance, playwright, context7, github, sentry, linear, atlassian, notion),
**Design**, **Code and review**, **Documents**, **Integrations** and **All**. Each plugin shows where it works
(Claude Code, Cowork, claude.ai). A change takes effect from the next Claude Code session.

## MCP servers

The **MCP servers** tab reads the configuration of all four agents:

| Agent       | Scope              | File                                                                           |
| ----------- | ------------------ | ------------------------------------------------------------------------------ |
| Claude Code | `user`             | `~/.claude.json` → `mcpServers`                                                |
| Claude Code | `local`            | `~/.claude.json` → `projects.<directory>.mcpServers`                           |
| Claude Code | `project`          | `<project>/.mcp.json`                                                          |
| Codex       | `user`             | `~/.codex/config.toml` (or `$CODEX_HOME/config.toml`) → `[mcp_servers.<name>]` |
| Cursor      | `user` / `project` | `~/.cursor/mcp.json` / `<project>/.cursor/mcp.json`                            |
| Gemini CLI  | `user` / `project` | `~/.gemini/settings.json` / `<project>/.gemini/settings.json`                  |

Each server shows its scope, transport (`stdio`, `http`, `sse`), command or URL, and a button that reveals the file.

### How disabling is stored

Agents have no common "disabled" flag, so each format is handled in its own way, so that enabling restores exactly
the same configuration:

| Server                           | Disable                                                                                                                                                                                                   | Enable                                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Codex                            | `enabled = false` in the server section of `config.toml`                                                                                                                                                  | `enabled = true`                                                                                |
| Claude Code, project `.mcp.json` | the name goes to `disabledMcpjsonServers` in `<project>/.claude/settings.local.json`; the `.mcp.json` file from the repository stays untouched, and `settings.local.json` is added to `.git/info/exclude` | the name moves to `enabledMcpjsonServers`                                                       |
| Claude Code `user` / `local`     | the configuration is saved in Skribly's stash (`mcp-stash.json` in the data directory), and the server is removed with `claude mcp remove` (without the CLI: from the file)                               | restored with `claude mcp add-json` (without the CLI: into the file) and removed from the stash |
| Cursor, Gemini                   | as above: Skribly's stash and removing the entry from the file                                                                                                                                            | the entry returns to the file                                                                   |

Servers in the stash appear on the list as disabled. Skribly also reads disables made by hand
(`disabledMcpjsonServers` in the project settings and in `~/.claude.json`, `disabled: true` in the entry). The agent
sees the change in a new session.

### Adding and removing a server

**MCP servers → Add MCP server**: you can add a server to several agents at once by giving a name (letters, digits,
`.`, `-`, `_`), a transport, and a command with arguments and environment variables, or an `http(s)` URL with
headers. Skribly saves it in each agent's format:

| Agent       | How                                                                                                                                                         |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code | `claude mcp add-json <name> '<json>' --scope <scope>` (`type` field), without the CLI into the file                                                         |
| Codex       | a new `[mcp_servers.<name>]` section in `~/.codex/config.toml` (Codex reads only the user configuration), with `[mcp_servers.<name>.env]` or `http_headers` |
| Cursor      | `mcpServers` in `mcp.json` (`command`/`args`/`env` or `url`/`headers`)                                                                                      |
| Gemini CLI  | `mcpServers` in `settings.json` (`httpUrl` for HTTP, `url` for SSE)                                                                                         |

The trash icon next to a server (after confirmation) deletes the entry from the file (for Codex, the whole section
with subtables) and from Skribly's stash.

## Claude Design → code

You design in Claude Design, and the agent implements the design in your app using its components and tokens.

**How to do it:**

1. **Plugins & MCP → Claude Design → Open Claude Design**. A Claude tab opens in Skribly's Browser (separate profile,
   you sign in once).
2. In Claude Design choose **Export → .zip** or standalone HTML. The file is saved to `Downloads/Skribly Design/` and
   appears on the list (with a "Downloaded … from Claude" message).
3. Choose an agent in **Will implement:** and click **Implement** next to the package. You can point to a package
   that isn't on the list with **Choose package…** (`.zip`, `.html`, `.htm`, `.md`, and on macOS also a folder).

What happens:

1. The package is extracted to `<project>/.skribly/design/<name>-<date>/` (without `__MACOSX`, `.DS_Store`,
   `node_modules`, `.git`; a single folder inside is flattened; paths outside the directory are rejected).
2. Skribly looks for an entry file: `handoff*.md`, `readme*.md`, `claude*.md`, `prompt*.md`, then `index.html`,
   then any `.html`.
3. An agent terminal starts with the prompt: review the package and the existing code (stack, components, tokens,
   routing), list a plan and wait for "ok"; keep colors, typography, spacing, copy and assets, but build from the
   project's components instead of copying the HTML; finally check the result in the preview (desktop and phone) and
   accessibility; commit only after approval, without Co-Authored-By trailers.

## Claude in Skribly

At the bottom of the Claude Design tab there are shortcuts to claude.ai. Clicking opens the page in the Claude tab of
Skribly's Browser, and the ↗ icon opens it in the system browser.

| Shortcut               | URL                           |
| ---------------------- | ----------------------------- |
| Claude Design          | `https://claude.ai/design`    |
| Artifacts              | `https://claude.ai/artifacts` |
| Claude Code on the web | `https://claude.ai/code`      |
| Scheduled              | `https://claude.ai/scheduled` |
| Customize              | `https://claude.ai/customize` |
