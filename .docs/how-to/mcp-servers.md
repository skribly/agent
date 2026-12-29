# MCP servers of every agent

The **MCP servers** tab (in **Plugins & MCP**) lists the servers that Claude Code, Codex, Cursor and Gemini have
configured, for you and for the open project, and can check that one of them really starts and answers. It can also
copy one server entry from one agent to another. Nothing runs by itself and no secret is ever shown.

← [Documentation index](../README.md)

![The MCP servers tab with the test of a server open](../screenshots/mcp-test.jpg)

## The list

One card per agent. Each row shows the name, the scope (everywhere, project, project only for you), how the server
starts (`stdio` for a program the agent runs, `http` or `sse` for an address) and the command or address. Hover the
folder button to see the file the entry comes from; press it to open that file. The switch turns a server off without
destroying its configuration, as before.

| Agent       | Read from                                                                               |
| ----------- | --------------------------------------------------------------------------------------- |
| Claude Code | `~/.claude.json` (user, and per project), `.mcp.json` in the project                    |
| Codex       | `~/.codex/config.toml` (`[mcp_servers.NAME]`, with its `env` and `http_headers` tables) |
| Cursor      | `~/.cursor/mcp.json`, `.cursor/mcp.json` in the project                                 |
| Gemini      | `~/.gemini/settings.json`, `.gemini/settings.json` in the project                       |

## Test a server

Press the pulse button on a row (or Tab to it and press Enter). A dialog opens and shows what the test would do:

- for a program: the command with its arguments, and the folder it would start in;
- for an address: the address;
- the names, never the values, of the environment variables and headers that come from the configuration.

Nothing has started yet. Press **Run test** to go on, or Escape to cancel. The test then

1. starts the program the way its agent would (or sends the request to the address),
2. does the first handshake (`initialize`) and asks for the list of tools (`tools/list`),
3. stops the program, with everything it started.

The result says either **answers in N ms, K tools** (with the tool names), or why not: no answer within the time limit
(20 seconds), the program ended before it answered (with its exit code and the last lines it printed), it prints
something that is not an MCP message, the command was not found, or the server wants a login (HTTP 401 or 403). A
badge stays on the row until you reload the list.

A server that is switched off is not started: switch it on first.

### With the network switched off

When **Settings → Privacy & network → no network calls by the app** is on, a server with a remote address is not
contacted, and the dialog says so. An address on this machine (`localhost`, `127.0.0.1`) is still tested, because it
never leaves the computer. A program that you start with a command is not stopped by the switch, but whatever that
program does on the network is its own traffic, not the app's.

### Secrets

Values of environment variables and headers, `user:password@` in an address, query values of an address and the value
that follows an argument such as `--token`, `--api-key` or `--password` are shown as `•••`. The same values are cut
out of any error text before it reaches the screen. Nothing of this is written to a log.

A reference such as `${TOKEN}` in an address stays visible as written. A server from a project file may use only the
variables its own entry declares; the environment of the app is read only for servers of your own files, so a cloned
repository cannot send a variable of yours to an address.

## Copy a server to another agent

Press the copy button on a row, choose the agent and the scope (Codex has only the user file; Cursor and Gemini have
user and project; only Claude Code has "project, only for you"). The dialog shows

- the file that would change,
- the one entry that would be written, in the format of that agent, with the values of variables and headers hidden.
  References such as `${GITHUB_TOKEN}` stay visible and are converted to the other agent's syntax (for Codex they
  become `env_vars` and `bearer_token_env_var`),
- the name of the backup.

**Write this entry** then copies the file next to itself as `NAME.skribly-backup-DATE` (owner-only permissions) and adds
the entry. Other entries are left as they are. An entry that already exists under that name is never replaced, and a
JSON file that cannot be read is never touched. The values of variables that are written out in the source entry go
into the new entry as they are, the same way they would if you added the server yourself; prefer references to
variables.

The agent sees the change in a new session.

## Keyboard

Every button is a native button and every choice a native list: Tab and Shift+Tab move, Enter or Space press, the
arrow keys change a choice, Escape closes the dialog and the focus returns to the button that opened it. The result of
a test is announced to a screen reader.
