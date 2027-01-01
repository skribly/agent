# Troubleshooting

The most common problems with installation, agent detection, terminals, the browser, trackers and git, with the cause
and a concrete fix.

← [Documentation index](../README.md)

## Agent is not detected

**Symptom:** in **Settings → Agents** the agent has a "not installed" badge, even though it works in the terminal.

1. Click **Detect again** (the list is cached for 5 minutes).
2. Check where the agent is: `which claude` (Windows: `where claude`). Skribly searches the `PATH` from your login shell
   (`$SHELL -ilc env`) as well as `~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`.
3. If you add the agent's directory to `PATH` only in `~/.zshrc` inside a conditional block for interactive sessions,
   or in a file the login shell doesn't read, move the entry to `~/.zprofile` / `~/.bash_profile` (or to `~/.zshrc`
   without conditions).
4. A shell with a very slow startup (over 5 s) won't return its environment in time. Speed up the startup or add a
   symlink to the agent in `~/.local/bin`.
5. Windows: Skribly doesn't read the shell. **Detect again** reads the `PATH` of Windows and the folders that the
   installers use, such as `%LOCALAPPDATA%\cursor-agent`, so a restart isn't needed after an install.
6. macOS and Linux: restart Skribly after changing `PATH`. The login shell is read once at startup.

## Claude Code only in the VS Code extension

Skribly finds the Claude Code binary from the extension (`~/.vscode/extensions/anthropic.claude-code-*/resources/native-binary/claude`,
also Cursor, Windsurf, VSCodium), from `~/.claude/local`, from `~/.local/bin` and (macOS) from the Claude app. The
terminal runs it by its full path. If that doesn't happen:

- open VS Code once after updating the extension so it unpacks the binary,
- or install the CLI: `npm install -g @anthropic-ai/claude-code`.

Claude plugins (install, uninstall) require a working `claude`.

## Terminal doesn't open (node-pty)

**Symptom:** **New session** returns an error about `pty.node`, `node-pty` or "posix_spawnp failed".

- **From source:** after changing the Node or Electron version, delete `node_modules` and run `npm install`.
- **Built app:** `node-pty` must be unpacked from the archive (`asarUnpack` in `electron-builder.yml`). If you build it
  yourself, don't remove that entry.
- **No shell:** Skribly runs `$SHELL` (default `/bin/zsh` on macOS, `/bin/bash` on Linux), and on Windows `pwsh` or
  `powershell.exe`. Check that `$SHELL` points to an existing file.
- **First characters disappear:** the agent command is typed 400 ms after the shell starts. A very slow prompt (e.g. a
  heavy zsh theme) can lose them; start the agent manually in the pane or speed up the shell startup.

## The `Ctrl+B` shortcut doesn't reach the program in the terminal

This is intentional: `Ctrl+B` is the prefix for pane shortcuts and is intercepted before the terminal. Change the
prefix in tmux or the shortcut in the program. See [shortcuts](workspaces.md#keyboard-shortcuts).

## Agent state is wrong

Click the state badge in the pane: the **Why this state?** dialog shows the source (screen pattern or output
activity), the rule and the screen. A program that constantly redraws something (a clock, a progress bar) will show as
_working_.

## macOS: "can't be opened", "app is damaged"

The app is not signed or notarized.

- **System Settings → Privacy & Security → Open Anyway**, or
- `xattr -dr com.apple.quarantine "/Applications/Skribly Agent.app"`.

The message "is damaged and can't be opened" is also caused by quarantine; the same command helps. On macOS you
download updates manually from the link in the status bar.

## Windows: SmartScreen

"Windows protected your PC" → **More info → Run anyway**. The installer is not signed. Antivirus software can also slow
down the first terminal launch.

## Linux: AppImage and sandbox

- **Doesn't start:** `chmod +x Skribly-*.AppImage`.
- **"libfuse.so.2: cannot open"**: install FUSE 2 (`sudo apt install libfuse2` or `libfuse2t64` on Ubuntu 24.04)
  or run `./Skribly-*.AppImage --appimage-extract-and-run`.
- **"The SUID sandbox helper binary was found, but is not configured correctly"** or a user namespaces error (e.g.
  Ubuntu 23.10+ with AppArmor): install the `.deb` package, or as a workaround run with `--no-sandbox` (weaker isolation).
- **Tokens don't persist after a restart:** no keyring (gnome-keyring / KWallet). `safeStorage` doesn't encrypt, so
  Skribly keeps keys only in memory. Install and unlock a keyring.

## CDP port is in use

**Symptom:** after enabling **Share browser with agents** and restarting, the status bar doesn't show CDP, or the agent
connects to a different Chrome.

1. Check who is using the port: `lsof -i :9333` (macOS/Linux) or `netstat -ano | findstr 9333` (Windows).
2. Change the port in **Settings → Browser for agents → Port** (1024–65535).
3. Restart Skribly and update the address in the agent's MCP configuration (`--browserUrl` / `--cdp-endpoint`).

## Tracker returns 401 or 403

"The tracker rejected the key (HTTP 401/403)":

| Tracker          | Check                                                                                                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Jira Cloud       | that the **account e-mail** is filled in (without it Skribly treats the account as Server/DC and sends `Bearer`) and that the token is an API token from id.atlassian.com, not a password |
| Jira Server / DC | that the e-mail is **empty** and the token is a Personal Access Token                                                                                                                     |
| Redmine          | that the administrator enabled the REST API; that the key is from **My account → API access key**                                                                                         |
| GitHub           | that the fine-grained token has **Issues: Read-only** for the right repositories and the organization approved it; Enterprise: address with `/api/v3`                                     |
| GitLab           | `read_api` scope, token not expired                                                                                                                                                       |
| Linear           | a personal key (Personal API key), not OAuth                                                                                                                                              |

After fixing: pencil next to the account → new token → **Save and test**.

"Not found (HTTP 404)" usually means a wrong address (e.g. Redmine with `/issues` at the end) or a GitHub/GitLab task
key without the repository (`owner/repo#123`).

## Tracker fails behind a company VPN or proxy ("unable to verify the first certificate")

A company VPN or a TLS-inspecting proxy signs traffic with its own root certificate, which is in the system's store but not in
the roots built into the app. **Settings → Privacy and network → Trust the system certificate store** (on by default) adds
the system's roots to the app's for this run, in memory only, and gives agent panes `NODE_USE_SYSTEM_CA=1`. It needs a Node
with `tls.setDefaultCACertificates`; the setting does nothing on an older runtime. A connection whose certificate no store
trusts is still refused. If the switch is on and a tracker still fails, check that the company root is installed in the
system store (Keychain Access, `certmgr.msc` or `/usr/local/share/ca-certificates`).

## Git refuses to remove a worktree

"contains modified or untracked files, use --force to delete it": the worktree has uncommitted changes. Skribly asks
whether to remove it anyway. If you want to keep them, commit first or run `git stash` in that worktree. The branch
stays in both cases.

"is locked": the worktree is locked (`git worktree unlock <path>`). "is not a working tree": the directory was deleted
manually; `git worktree prune` in the repository cleans up the entry.

## Task branch was not created

**Start with an agent** creates a branch only with a clean repository (untracked files don't matter). Commit or
`git stash` and start again. `TASK.md` and `STATE.md` are created anyway.

## Hook without AI trailers doesn't work

- The repository uses `core.hooksPath` (husky, lefthook): git doesn't read `.git/hooks`. Add the cleanup to your own
  `commit-msg` (`git config core.hooksPath` shows the directory).
- A commit with `--no-verify` skips hooks.

## The Agent button for commits is disabled

It requires staged files and an agent with a headless mode (Claude Code, Codex, Cursor, Gemini, OpenCode, Copilot, Aider).

## WCAG/SEO audit: "The page did not load within 30 s"

Start the project's dev server and check the address (by default from **Settings → Projects → Dev-mode app URL**).
A page behind a login will show the login screen, because the audit runs in a separate, empty session.

## Skills don't download

The `git clone` message appears next to the repository address. Check `git` in `PATH`, the network and the address in
**Settings → Skills repository** (SSH requires a key in `ssh-agent`).

## Where to find more

- Data directory: **Settings → Updates → Data directory → Show**.
- Launching from a terminal shows main-process errors: macOS
  `"/Applications/Skribly Agent.app/Contents/MacOS/Skribly Agent"`.
- [Report an issue](https://github.com/skribly/agent/issues/new) with the version (**Help → About**)
  and your system.
