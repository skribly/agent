# Getting started

Going from installation to your first commit made with an agent takes about ten minutes. Skribly doesn't need a
separate Node.js install. You need `git` and at least one agent (e.g. Claude Code or Codex).

← [Documentation index](../README.md)

## Requirements

| What                                  | Why                                             | Notes                                                            |
| ------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| macOS 12+, Windows 10/11 or Linux x64 | the app                                         | Builds for Apple Silicon and Intel, Windows x64 and arm64.       |
| `git` in `PATH`                       | changes, commits, worktrees, downloading skills | Without git, file preview works, but the changes view doesn't.   |
| Agent CLI                             | terminals, chat, pipelines                      | See the [agent table](#agents). Skribly detects them on its own. |
| `ssh` (OpenSSH)                       | remote machines only                            | Keys in `ssh-agent` or `~/.ssh/config`.                          |

An app launched from Finder, the Dock or the applications menu gets a stripped-down `PATH`. That's why on macOS and
Linux Skribly reads the environment from your login shell once at startup (`$SHELL -ilc env`, 5 s limit) and appends
`~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`. Agents installed via nvm, Homebrew or `npm -g` are therefore
visible just like in your terminal. The window opens at once while that shell answers; agents, panes and anything
else that starts a program wait for it, so nothing runs with the short `PATH`.

## Installation

Download the latest version from the [Releases](https://github.com/skribly/agent/releases/latest) of the public
repository `skribly/agent`, which also holds the source; the full list of names is in
[Updates and releases](updates-and-releases.md#download-names).

| System                | File                                 | How to install                                                                                                                                                                     |
| --------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS, Apple Silicon  | `Skribly-<version>-arm64.dmg`        | Open the `.dmg` and drag the app to **Applications**.                                                                                                                              |
| macOS, Intel          | `Skribly-<version>-x64.dmg`          | Same as above. The `-mac.zip` packages are used by auto-update.                                                                                                                    |
| Windows x64 / arm64   | `Skribly-Setup-<version>.exe`        | One universal NSIS installer containing x64 and arm64; it picks the right one at install time. You choose the directory and whether to install just for yourself or for all users. |
| Windows x64           | `Skribly-Setup-<version>-x64.exe`    | The same installer with only x64, about half the size.                                                                                                                             |
| Windows arm64         | `Skribly-Setup-<version>-arm64.exe`  | The same installer with only arm64.                                                                                                                                                |
| Windows (portable)    | `Skribly-Portable-<version>-x64.exe` | Runs without installation. The portable version does not auto-update.                                                                                                              |
| Linux (AppImage)      | `Skribly-<version>-x86_64.AppImage`  | `chmod +x Skribly-*.AppImage && ./Skribly-*.AppImage`                                                                                                                              |
| Linux (Debian/Ubuntu) | `Skribly-<version>-amd64.deb`        | `sudo apt install ./Skribly-*.deb`                                                                                                                                                 |
| Linux (Fedora/RHEL)   | `Skribly-<version>-x86_64.rpm`       | `sudo dnf install ./Skribly-*.rpm`                                                                                                                                                 |

Each release also has stable, unversioned copies, so a link always points to the latest version:
`https://github.com/skribly/agent/releases/latest/download/<name>`.

| System               | Latest-version file                                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| macOS, Apple Silicon | [`Skribly-mac-arm64.dmg`](https://github.com/skribly/agent/releases/latest/download/Skribly-mac-arm64.dmg)                 |
| macOS, Intel         | [`Skribly-mac-x64.dmg`](https://github.com/skribly/agent/releases/latest/download/Skribly-mac-x64.dmg)                     |
| Windows (x64, arm64) | [`Skribly-Setup.exe`](https://github.com/skribly/agent/releases/latest/download/Skribly-Setup.exe)                         |
| Windows (x64)        | [`Skribly-Setup-x64.exe`](https://github.com/skribly/agent/releases/latest/download/Skribly-Setup-x64.exe)                 |
| Windows (arm64)      | [`Skribly-Setup-arm64.exe`](https://github.com/skribly/agent/releases/latest/download/Skribly-Setup-arm64.exe)             |
| Windows (portable)   | [`Skribly-Portable-x64.exe`](https://github.com/skribly/agent/releases/latest/download/Skribly-Portable-x64.exe)           |
| Linux AppImage       | [`Skribly-linux-x86_64.AppImage`](https://github.com/skribly/agent/releases/latest/download/Skribly-linux-x86_64.AppImage) |
| Linux deb            | [`Skribly-linux-amd64.deb`](https://github.com/skribly/agent/releases/latest/download/Skribly-linux-amd64.deb)             |
| Linux rpm            | [`Skribly-linux-x86_64.rpm`](https://github.com/skribly/agent/releases/latest/download/Skribly-linux-x86_64.rpm)           |

### macOS: the app is not signed

Skribly has no Apple Developer certificate or notarization, so Gatekeeper will block it on first launch.

**How to:**

1. Launch Skribly once and dismiss the message.
2. Open **System Settings → Privacy & Security**, scroll to the message about Skribly and click **Open Anyway**.
   On older macOS versions, right-click the app and choose **Open**.
3. Or remove the quarantine flag in a terminal:

   ```bash
   xattr -dr com.apple.quarantine "/Applications/Skribly Agent.app"
   ```

Updates still work: Skribly downloads the new version, checks its SHA-512 and replaces the app in place when it
quits. Details are in [Updates and releases](updates-and-releases.md).

### Windows: SmartScreen

The installer is not signed, so SmartScreen may show "Windows protected your PC". Click
**More info → Run anyway**.

### Check a download

Every release has a `SHA256SUMS.txt` with the SHA-256 of every file, the fixed names included. Download it next to the
installer and run, in that folder:

| System             | Command                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| macOS              | `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`                                                              |
| Linux              | `sha256sum -c SHA256SUMS.txt --ignore-missing`                                                                  |
| Windows PowerShell | `Get-FileHash .\Skribly-Setup.exe -Algorithm SHA256`, then compare it with that file's line in `SHA256SUMS.txt` |

`OK` (or the same hash) means the file is the one the release workflow built. What an install leaves on your
computer, and how to remove all of it, is in [Install footprint](../reference/install-footprint.md).

## Agents

Skribly looks for agents in `PATH` and in common install locations. It also finds Claude Code when it's installed only
as a VS Code, Cursor, Windsurf or VSCodium extension, in `~/.claude/local`, in `~/.local/bin` or (on macOS) bundled
with the Claude app. You can install missing ones with the commands in **Settings → Agents**, where each command can
be copied with one click.

| Agent         | Command        | Installation                                                                                 |
| ------------- | -------------- | -------------------------------------------------------------------------------------------- |
| Claude Code   | `claude`       | `npm install -g @anthropic-ai/claude-code`                                                   |
| Codex CLI     | `codex`        | `npm install -g @openai/codex`                                                               |
| Cursor Agent  | `cursor-agent` | `curl https://cursor.com/install -fsS \| bash`                                               |
| Gemini CLI    | `gemini`       | `npm install -g @google/gemini-cli`                                                          |
| OpenCode      | `opencode`     | `npm install -g opencode-ai`                                                                 |
| Copilot CLI   | `copilot`      | `npm install -g @github/copilot`                                                             |
| Aider         | `aider`        | `python -m pip install aider-install && aider-install`                                       |
| Amp           | `amp`          | `npm install -g @ampcode/cli`                                                                |
| Factory Droid | `droid`        | `curl -fsSL https://app.factory.ai/cli \| sh`                                                |
| Qwen Code     | `qwen`         | `npm install -g @qwen-code/qwen-code`                                                        |
| Goose         | `goose`        | `curl -fsSL https://github.com/block/goose/releases/download/stable/download_cli.sh \| bash` |
| Crush         | `crush`        | `brew install charmbracelet/tap/crush`                                                       |
| Kimi CLI      | `kimi`         | `npm install -g @moonshot-ai/kimi-code` (terminal only, no chat mode or pipelines)           |

After installing a new agent, click **Settings → Agents → Detect again** (the list is cached for 5 minutes).

## First launch and the tour

On first launch, after about a second, an animated tour starts. The cursor moves by itself through 15 places in the
app, switches views, "clicks" an element and describes what it's for. The next step appears roughly every
6 seconds.

| Key / button                      | Action                                        |
| --------------------------------- | --------------------------------------------- |
| `→` / **Next**                    | next step                                     |
| `←`                               | previous step                                 |
| **Pause** / **Auto**              | stop and resume automatic advancing           |
| `Esc` / ✕ / **Let's get started** | close (the tour won't start on its own again) |

You can start it again from **Help → Start tour**, from the command palette (`⌘K` → "Start tour") or from
**Settings → Editor & notifications → App tour**.

Skribly runs in the menu bar (macOS) or the system tray (Windows, Linux); its menu is described in [Workspaces](workspaces.md#tray-menu). Only one instance of the app can run.
A second launch brings up the existing window.

## Add a project

A project is a directory (usually a git repository). Agents, git, audits and skills work in the selected project's
directory.

**How to:**

1. Click the project switcher in the top bar and choose **Add project…**. The same option is in **Settings →
   Projects → Add project** and in the command palette.
2. Pick the directory. Skribly detects the repository's conventions:

   | Setting                     | How it's detected                                                                                                                                         |
   | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Base branch                 | the first existing one of `develop`, `main`, `master`, falling back to the first local branch                                                             |
   | Checks                      | `npm run lint/typecheck/test` (if present in `package.json`), `composer test`, `python manage.py test`, and `pytest` when there's only a `pyproject.toml` |
   | Dev URL                     | the port from `--port` in the `dev`/`start` script, otherwise `5173` for Vite and `3000` for everything else                                              |
   | Branch pattern              | `feature/{key}-{slug}`                                                                                                                                    |
   | Commit pattern and language | empty and "automatic", i.e. detected from history on every suggestion                                                                                     |

3. Adjust them in **Settings → Projects → Configure** and click **Save**. **Detect** runs detection again.

Removing a project from the list doesn't touch files on disk.

To start from a remote repository, pick **Clone from a link…** in the project menu or the palette. Paste a browser link, a clone address or `owner/name` for GitHub, and choose a folder. Private repositories use a connected Git account, your `gh` login or an SSH key, so never put a password in the link.

## Connect a tracker

**How to:**

1. **Settings → Task trackers → Add tracker**.
2. Choose Jira, Redmine, GitHub, GitLab or Linear and enter the URL and token. **Open tokens page** takes you
   straight to where you can generate one.
3. **Save and check**. Skribly saves the account, encrypts the token and immediately tests the connection
   ("Connected as …").

URLs, token permissions and the differences between Jira Cloud and Server are covered in
[Tasks and trackers](tasks-and-trackers.md).

## Run your first agent

**How to:**

1. Open **Agents** (`⌘2`) and click **New session**.
2. Choose an agent (ones that aren't installed are greyed out and show the install command) or **Terminal** for a
   plain shell.
3. Choose the **Project** and **Working copy**: the main one or a worktree (including a new one, **+ New worktree…**).
4. Optionally set a **Name for the CLI and other agents**, e.g. `reviewer`, choose **Terminal** or **Chat** mode and
   type the first message.
5. **Run**, or press `Enter` in the message field.

The agent runs in a pane with a detected state: _working_, _waiting for a decision_, _done_, _ready_. When a long
turn finishes while the Skribly window is in the background, you get a system notification. Everything about panes,
tabs and `Ctrl+B` shortcuts is in [Agents and workspaces](workspaces.md).

In **Chat** mode you can keep typing while the agent answers: a message sent during a turn waits under the
conversation, marked _Waiting for the answer to end_, and goes to the agent with the same session when the turn ends,
in the order you sent them. The cross on a waiting message takes it back, and **Stop** ends the answer and drops every
waiting message. `/clear` and `/model` are not taken during an answer; they stay in the message field until it ends.

You can start a tracker task even faster: **Tasks** → pick a task → **Start with an agent**. Skribly saves the
description to `.skribly/tasks/<KEY>/TASK.md`, creates a branch and sends the agent a ready-made prompt.

## First commit

**How to:**

1. Open **Code & git** (`⌘4`), **Changes** tab.
2. Stage files (`+` next to a file or next to the "Changes" header).
3. Click **Suggest**. Skribly writes the message following the pattern from the repository history, without a
   language model, and shows where it got the type, scope and template from.
4. Optionally, **Agent** improves the message based on the staged diff.
5. **Commit**, or `⌘Enter` in the message field. When nothing is staged, the button reads **All + commit**.

The message never gets `Co-Authored-By` or "Generated with…" trailers. To strip them from commits made by agents in
the terminal too, click **Hook without AI trailers** at the bottom of the changes panel. Details:
[Code and git](code-and-git.md).

## What's next

- [Skills](skills.md): install procedures from agent-skills in your project.
- [Pipelines](pipelines.md): Claude plans, Codex implements, Claude reviews.
- [CLI and MCP](../reference/cli-and-mcp.md): let agents launch a reviewer next to themselves.
