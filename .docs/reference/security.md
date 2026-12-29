# Security and privacy

Skribly sends no telemetry and has no server of its own. Secrets are kept in the system password store, the UI has no
access to Node, and the only ports (CDP and the control API) listen only on `127.0.0.1` and are optional. This page
lists what is stored, where, and whom Skribly connects to.

← [Documentation index](../README.md)

## What is stored and where

| Data                                  | Where                                                                 | Protection                                                                                                                                                                                                                                             |
| ------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tracker and Git tokens                | `secrets.json` in the data directory                                  | encrypted with the asynchronous Electron `safeStorage` API (macOS Keychain, DPAPI, libsecret or KWallet). If encryption is unavailable or the store refuses a call, kept in memory only for the session, never in plain text. See [Secrets](#secrets). |
| Tracker accounts (URL, Jira email)    | `trackers.json`                                                       | plain JSON, no keys                                                                                                                                                                                                                                    |
| Settings, projects, layout, pipelines | JSON files in the data directory                                      | plain JSON                                                                                                                                                                                                                                             |
| Disabled MCP servers                  | `mcp-stash.json`                                                      | plain JSON; **contains the server configuration, including environment variables and headers**, if it had keys in it                                                                                                                                   |
| Logins in browser tabs                | `persist:claude`, `persist:codex`, … partitions in the data directory | Chromium cookies                                                                                                                                                                                                                                       |
| Task content                          | `<project>/.skribly/tasks/`                                           | excluded from git via `.git/info/exclude`                                                                                                                                                                                                              |
| Secrets of a chat (`VAULT_…`)         | `secrets.json`; their names in `chat-secrets.json` and `chats.json`   | encrypted the same way as the tokens above. Given to the agent of a chat they are attached to as environment variables; a value never goes back to the window and is replaced with its name in the answers.                                            |
| Control API token                     | `~/.skribly/control.json`                                             | permissions `600`; random token (32 bytes), new on every startup                                                                                                                                                                                       |

The full list of files is in [Architecture](architecture.md#data-files).

Tracker tokens aren't shown in the UI and never end up in project files or in prompts. Agent sessions started by
Skribly receive them as environment variables (`REDMINE_API_KEY`, `JIRA_API_TOKEN`, `GITHUB_TOKEN`…) so that skills from
agent-skills can fetch tasks. An agent can therefore read them, just like any program in your terminal.

## Secrets

- Tokens go through `safeStorage.encryptStringAsync` and `decryptStringAsync`, gated by `isAsyncEncryptionAvailable()`;
  the synchronous calls are gone. `secrets.json` keeps the same base64 format, so tokens saved by an earlier version
  still decrypt.
- When a decrypt answers `shouldReEncrypt` (the store rotated its key), the token is encrypted again and written back.
- When the store is unavailable or refuses a call (a locked keyring, for example), a new token stays in memory for the
  session and is offered to the store again on its next read; nothing is written to disk in plain text, and a token
  that cannot be decrypted is read again next time instead of being dropped.
- On Linux, when the store falls back to `basic_text` (no GNOME Keyring or KWallet found), tokens are only obfuscated.
  The first save of a session then shows one warning that says how to install a keyring.
- `--self-test-secrets` is a hidden start flag for the release workflow: it writes, reads, reads again and deletes a
  throwaway secret, checks that `secrets.json` held it encrypted, and exits 0 or 1. It runs before the single-instance
  lock and opens no window.

## Sharing the screen

**Settings → Privacy and network → Hide private data while the screen is shared** (also in the command palette) paints
over what a viewer should not read: keys and tokens in the shape of known services, `name=value` secrets, e-mail
addresses, the names of the connected Git and tracker accounts, one-time sign-in codes, and the links of the remote view
and of a guest. It covers chats, diffs, the editor, settings and terminals, and the title bar shows a button while it is
on.

- The app cannot tell that a screen is shared or recorded. Turn it on before you start.
- The text itself does not change, so copying still gives the real value. A drawn LaTeX formula with private text in it
  shows its source instead, with that text covered.
- Web pages in the preview browser, images, window titles and system notifications are not covered.
- It works by pattern. A secret without a known shape, or one split over several lines, can stay visible.

## UI isolation

- The main window runs in the sandbox with `contextIsolation: true` and no Node; the preload exposes only `invoke`,
  `on`, `pathForFile`, `setZoomFactor` and `platform`. The UI can call only methods from the `Api` contract, and only
  the app page itself gets an answer.
- The UI's Content-Security-Policy: scripts and workers only from the app, no `eval`, no plugins, network only to the
  app and the two translation services, which the demo mode calls from the page.
- The main window shows only the app page: a navigation elsewhere is refused, and only `https:` links go to the system
  browser.
- Every session denies permission requests (camera, microphone, notifications, location, external protocols and the
  rest) except clipboard writes and full screen.
- `<webview>` (preview and agent tabs): preload removed, `nodeIntegration: false`, `contextIsolation: true`,
  sandboxed, web security on, and only `http:`, `https:` or `about:blank` as a first address. New windows are blocked;
  the exception is `https:` login windows of known providers (Google, Apple, Microsoft, OpenAI, Anthropic, Cursor,
  GitHub), and other `https:` links go to the system browser.
- Picking an element on a page adds nothing to it: the question runs in an isolated JavaScript world of the `<webview>`,
  the page has no channel to the app, and the answer is checked and cut in the main process. Its text enters the composer
  through the same key filter as a paste and is marked as page content (`src/main/services/page-pick.ts`).
- `openExternal` from a button in the app accepts only `http(s)` URLs.
- **Open file** with no editor chosen hands the file to the system, so a type that runs a program or a launcher (`.exe`,
  `.ps1`, `.app`, `.terminal`, `.workflow`, `.appref-ms`, a disk image and the rest of the list in
  `src/main/open-target.ts`) is refused, and so is, on macOS and Linux, any file with an execute bit; both checks read
  the real file behind a symbolic link. An editor may open all of them.
- Each item of Electron's own checklist and its state: [Electron security checklist](electron-checklist.md).
- The hidden audit window has `sandbox: true` and a separate session.

## Running commands

- Commands (git, agents, editors) are run via `execFile` without a shell, so arguments aren't interpreted.
  Exception: `.cmd`/`.bat` files on Windows.
- Every command has a time limit and an output size limit.
- Reading and writing files, discarding changes and searching reject paths outside the project directory.
- Extracting packages (Open VSX, Claude Design) rejects paths that escape the target directory.
- The Extensions store never follows a symbolic link: every read, write and removal walks from its folder to the
  target and refuses a link, a component of the wrong type, or a real path outside the folder. Index entries are
  checked again on every read, and a team addition switched on for a project counts as off as soon as its content
  changes outside the app. One race remains: Node has no `openat`, so a folder swapped for a link by another local
  process between the check and the operation can still be followed. A removal first renames the folder to a random
  sibling name and deletes that, which narrows the window but does not close it. See [Extensions](../how-to/extensions.md#what-the-store-refuses-and-why).
- Themes are only read as JSON; extension code is never run. Downloads come only from `open-vsx.org`.
- Agent terminals run with your permissions. An agent in a terminal can do whatever you can do in a terminal.

## Ports

| Port                     | Default                  | Bound to    | Who has access                                                                                                 |
| ------------------------ | ------------------------ | ----------- | -------------------------------------------------------------------------------------------------------------- |
| Chrome DevTools Protocol | off; `9333` when enabled | `127.0.0.1` | **any program on this computer**, without authentication; it sees all tabs, including logged-in profiles       |
| Control API              | on, random free port     | `127.0.0.1` | processes that read the token from `~/.skribly/control.json` (constant-time comparison, `401` without a token) |

Enable CDP only while you're working with agents. Turn off the control API if you don't use it.

## No telemetry. Network connections

Skribly sends no statistics, crash reports or identifiers. Every place where the app itself talks to the network, every
folder outside its own data folder that it reads or writes and every local port it opens is listed, with when and why, in
[Privacy: the network, the disk and the local ports](privacy.md). That page is written from the list in
`src/shared/privacy.ts`, which **Settings → Privacy and network** shows, and a test fails when the code has a call that
the list does not name.

**Settings → Privacy and network → No network calls by the app** switches all of those calls off at once: each ends with
a calm "switched off" message before anything is sent. It also stops the app's own page from loading anything off this
computer, such as a remote image in a task's description, a badge in the Markdown preview of a README or an avatar. It is
off by default. Addresses on `localhost` stay open. The
agents you run in panes (Claude Code, Codex…), the programs they start, `ssh`, the `claude mcp` and `npx` commands that MCP configuration starts, and the pages you open in the Browser are
their own programs and the browser's own traffic, and the switch does not reach them.

The Dashboard computes token usage locally from the session files of the agents; nothing is sent.

## Reporting security issues

Do not open a public issue. Write to contact@skribly.pl, as [SECURITY.md](../../SECURITY.md) describes.
