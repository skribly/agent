# Getting started

Going from installation to your first commit made with an agent takes about ten minutes. Skribly doesn't need a
separate Node.js install. You need `git` and at least one agent (e.g. Claude Code or Codex).

← [Documentation index](../README.md)

## Requirements

| What                                  | Why                                             | Notes                                                            |
| ------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| macOS 13+, Windows 10/11 or Linux x64 | the app                                         | Builds for Apple Silicon and Intel, Windows x64 and arm64.       |
| `git` in `PATH`                       | changes, commits, worktrees, downloading skills | Without git, file preview works, but the changes view doesn't.   |
| Agent CLI                             | terminals, chat, pipelines                      | See the [agent table](#agents). Skribly detects them on its own. |
| `ssh` (OpenSSH)                       | remote machines only                            | Keys in `ssh-agent` or `~/.ssh/config`.                          |

An app launched from Finder, the Dock or the applications menu gets a stripped-down `PATH`. That's why on macOS and
Linux Skribly reads the environment from your login shell once at startup (`$SHELL -ilc env`, 5 s limit) and appends
`~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`. Agents installed via nvm, Homebrew or `npm -g` are therefore
visible just like in your terminal. The window opens at once while that shell answers; agents, panes and anything
else that starts a program wait for it, so nothing runs with the short `PATH`.

## Installation

The quickest way is one command. It downloads the newest release from the public repository
[`skribly/agent`](https://github.com/skribly/agent), checks its SHA-256 against the release's `SHA256SUMS.txt`, stops
on any difference and installs the app for you, with no first-run warning (why: [Code signing](code-signing.md)).

| System  | Command                                                  | What it does                                                                                                                               |
| ------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| macOS   | `curl -fsSL https://agent.skribly.pl/install.sh \| bash` | copies `Skribly Agent.app` from the disk image of your Mac's chip into `/Applications` (or `~/Applications`), with no sudo                 |
| macOS   | `brew install --cask skribly/tap/skribly-agent`          | the same through Homebrew ([skribly/homebrew-tap](https://github.com/skribly/homebrew-tap))                                                |
| Linux   | `curl -fsSL https://agent.skribly.pl/install.sh \| bash` | installs the `.deb` (apt) or `.rpm` (dnf, zypper) with sudo; without root or sudo, the AppImage into `~/.local/bin` with a menu entry      |
| Windows | `irm https://agent.skribly.pl/install.ps1 \| iex`        | in PowerShell: the installer of your PC's architecture, silently and for your user only, with no administrator rights                      |
| Windows | `scoop install skribly/skribly-agent`                    | the portable build through Scoop, after `scoop bucket add skribly https://github.com/skribly/scoop-bucket`; it updates with `scoop update` |

The scripts are short and meant to be read first: [`install.sh`](https://agent.skribly.pl/install.sh) and
[`install.ps1`](https://agent.skribly.pl/install.ps1); their source is `scripts/install/` in the repository. Options, all
optional: `SKRIBLY_VERSION=1.1.0` installs a given release; on Linux `SKRIBLY_LINUX_FORMAT=appimage` installs per user
without sudo (`curl -fsSL https://agent.skribly.pl/install.sh | SKRIBLY_LINUX_FORMAT=appimage bash`); on macOS
`SKRIBLY_APP_DIR` picks the folder.

### Direct downloads

Every file is also on the [Releases](https://github.com/skribly/agent/releases/latest) page and on
[agent.skribly.pl](https://agent.skribly.pl/download/); the full list of names is in
[Updates and releases](updates-and-releases.md#download-names).

| System                | File                                 | How to install                                                                                                                                                                     |
| --------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS, Apple Silicon  | `Skribly-<version>-arm64.dmg`        | Open the `.dmg` and drag the app to **Applications**.                                                                                                                              |
| macOS, Intel          | `Skribly-<version>-x64.dmg`          | Same as above. The `-mac.zip` packages are used by auto-update.                                                                                                                    |
| Windows x64 / arm64   | `Skribly-Setup-<version>.exe`        | One universal NSIS installer containing x64 and arm64; it picks the right one at install time. You choose the directory and whether to install just for yourself or for all users. |
| Windows x64           | `Skribly-Setup-<version>-x64.exe`    | The same installer with only x64, about half the size.                                                                                                                             |
| Windows arm64         | `Skribly-Setup-<version>-arm64.exe`  | The same installer with only arm64.                                                                                                                                                |
| Windows (portable)    | `Skribly-Portable-<version>-x64.exe` | Runs without installation. The portable version does not update itself; it says when a new one is out.                                                                             |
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

### The first start of a direct download

Skribly is a free open-source project and does not pay for Apple or Microsoft signing certificates, so a file
downloaded in a browser gets a one-time question from the system. The one-line commands, Homebrew and Scoop skip it.

- **macOS:** "Apple could not verify Skribly Agent". Click **Done**, open **System Settings → Privacy & Security**,
  scroll to Security and click **Open Anyway** next to Skribly Agent, then confirm with your password. Or, in a
  terminal: `xattr -dr com.apple.quarantine "/Applications/Skribly Agent.app"`. The app carries an ad-hoc signature;
  it updates itself and checks the SHA-512 of every update before replacing itself
  ([Updates and releases](updates-and-releases.md)).
- **Windows:** "Windows protected your PC". Click **More info**, then **Run anyway**.
- **Linux:** an AppImage needs to be made executable first: `chmod +x Skribly-*.AppImage`. The `.deb` and `.rpm`
  packages need nothing extra.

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
with the Claude app. A missing one is installed by clicking it on the dashboard or with its button in **Settings → Agents**; nothing has to
be typed. Skribly first installs what the installer needs (Node.js or Python; on macOS Homebrew asks for a click) and
then opens the sign-in of Claude Code, Codex, Cursor, Gemini, Grok Build or Antigravity, unless you are signed in
already.

No terminal opens on the way. The window shows the steps and a progress bar, with a percentage when the installer prints
one. What an installer asks appears as buttons, or as a password field whose content goes straight to the installer and
is saved nowhere. The sign-in opens your browser; if it does not, **Open the sign-in page** and **Copy link** are
beside it, and a code that the page shows is pasted into the field below. The window notices by itself when you are
signed in. Only when Gemini CLI uses an API key, or Antigravity CLI is older than 1.5.28, click **Done** yourself. The
command and the output of the program are under **Technical details**.

| Agent           | Command        | Installation                                                                                                                      |
| --------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code     | `claude`       | `npm install -g @anthropic-ai/claude-code`                                                                                        |
| Codex CLI       | `codex`        | `npm install -g @openai/codex`                                                                                                    |
| Cursor Agent    | `cursor-agent` | `curl https://cursor.com/install -fsS \| bash`                                                                                    |
| Gemini CLI      | `gemini`       | `npm install -g @google/gemini-cli`                                                                                               |
| OpenCode        | `opencode`     | `npm install -g opencode-ai`                                                                                                      |
| Copilot CLI     | `copilot`      | `npm install -g @github/copilot`                                                                                                  |
| Aider           | `aider`        | `python -m pip install aider-install && aider-install`                                                                            |
| Amp             | `amp`          | `npm install -g @ampcode/cli`                                                                                                     |
| Factory Droid   | `droid`        | `curl -fsSL https://app.factory.ai/cli \| sh`                                                                                     |
| Qwen Code       | `qwen`         | `npm install -g @qwen-code/qwen-code`                                                                                             |
| Goose           | `goose`        | `curl -fsSL https://github.com/block/goose/releases/download/stable/download_cli.sh \| bash`                                      |
| Crush           | `crush`        | `brew install charmbracelet/tap/crush`                                                                                            |
| Kimi CLI        | `kimi`         | `npm install -g @moonshot-ai/kimi-code` (terminal only, no chat mode or pipelines)                                                |
| Grok Build      | `grok`         | `curl -fsSL https://x.ai/cli/unified/install.sh \| bash` (Windows: `irm https://x.ai/cli/unified/install.ps1 \| iex`)             |
| Antigravity CLI | `agy`          | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` (Windows: `irm https://antigravity.google/cli/install.ps1 \| iex`) |

Grok Build is the successor of the Cursor CLI. It signs in with its own account, so keep **Cursor Agent** to work on a
Cursor plan.

After installing a new agent yourself, click **Settings → Agents → Detect again** (the list is cached for 5 minutes).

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

### Choose a project

A click on a project's name in the sidebar of the Agents view, or a choice in the project menu of the title bar, makes
the project current and opens its workspace with its sessions. The arrow beside the name folds the list. The bin button
on a session's row deletes a chat or closes a terminal after a question; the project files stay.

### Remove a project from the list

The bin button **Remove from list** is next to each project in the project menu of the title bar, on the dashboard and,
when you point at a row, in the sidebar of the Agents view. After a question Skribly forgets the project and its
settings. The folder on the disk, the repository and the sessions stay, and you can add the folder again at any time.

Sessions whose folder belongs to no project stand under **Other directories** in the same sidebar. The bin button on such a
row takes the directory off the list. An empty one leaves at once; one with sessions asks first, because its terminals are
closed and its chats deleted. The files in the directory stay.

### Archive a finished project

**Settings → Projects → Configure → Archive** takes a finished project out of the places where you choose one: the
project switcher, the command palette, the dashboard, **New session**, starting a task, **Another project…** in the chat
and the recent projects of the tray menu. Nothing else changes: its sessions keep running and stay in the Agents view under the project, marked
**archived**, and its settings, tasks and files stay as they are. If it was the current project, the app switches to
another one.

Archived projects are listed under **Archived projects** in the same place. **Restore** brings one back with its
settings, and so does adding its folder again. When you work in a session of an archived project, that project stays
selected in the fields of the dialogs you open from there.

To start from a remote repository, pick **Clone from a link…** in the project menu or the palette. Paste a browser link, a clone address or `owner/name` for GitHub, and choose a folder. Private repositories use a connected Git account, your `gh` login or an SSH key, so never put a password in the link.

## Connect a tracker

**How to:**

1. **Settings → Task trackers → Add tracker**.
2. Choose Jira, Redmine, GitHub, GitLab or Linear and enter the URL and token. **Open tokens page** takes you
   straight to where you can generate one.
3. **Save and test**. Skribly saves the account, encrypts the token and immediately tests the connection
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
