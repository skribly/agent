# Privacy: the network, the disk and the local ports

This page is written by `node scripts/privacy-doc.mjs` from `src/shared/privacy.ts`, the list that **Settings → Privacy and network** shows. Do not edit it by hand. `test/network-calls.test.ts` reads `src/main` and fails when a network call, a folder outside the data folder or a local port exists that the list does not name, so the page and the app cannot drift apart.

← [Documentation index](../README.md) · [Security and privacy](security.md)

## The switch

Settings → Privacy and network has the switch **No network calls by the app**. It is off by default, so nothing changes for anyone who does not ask for it. When it is on, every call in the first list below ends with a calm "switched off" message before anything is sent. Addresses on `localhost`, `127.0.0.1` and `::1` stay open, because they never leave the machine.

Every network call of the app goes through one small module, `src/main/services/network.ts` (`netFetch`, `guard` and `networkBlocked`). The test checks that each call in the list is behind it, and that no other bare `fetch` exists in the main process.

## What the switch does not cover

- **Agents in panes.** Claude Code, Codex, Cursor and the others are programs you run in panes. They have their own connections, their own tokens and their own settings. This switch does not reach them.
- **Agents started in the background.** Commit suggestions, pipelines, the review by a second agent and tasks from MCP tools run the same agents without a panel. The reviewer gets the changes of the chat's folder, without the keys found in them. Their network traffic is the agent's traffic, not the app's.
- **MCP servers and npx.** The claude mcp and npx commands started from the MCP server configuration make their own network traffic. That is the traffic of those programs, not of the app.
- **Terminals and SSH.** The shell, commands and SSH connections in panes work as in an ordinary terminal.
- **Browser preview.** The pages you open in the preview are loaded by the browser itself, as in any other. Text that is not an address goes to the search engine chosen in Settings (DuckDuckGo at first).
- **Links.** A link opens in the system browser only after you click it.
- **Window snapshot.** Paperclip, Window… lists the windows open on the desktop and saves a snapshot of the chosen window in the app's data folder, as an attachment of the draft. Nothing is captured until you open that list, and the snapshot leaves this computer only when you send the draft. On macOS the system asks for the Screen Recording permission. The text shown in the snapshot is read on this computer by the system text recognition (Vision on macOS, Windows.Media.Ocr on Windows, tesseract on Linux if installed) and saved next to the snapshot as a text file, which is added to the draft too.

## Network calls

### App updates (`updates`)

- **To:** github.com/skribly/agent and the GitHub file server it redirects to
- **What:** Asks the releases of the public repository skribly/agent on GitHub whether there is a newer version, and downloads it; on the beta channel it also reads the list of test releases. It sends no token.
- **When:** 8 seconds after start and every 4 hours while "Update automatically" is on, and when you click "Check for updates".
- **Why:** So that you get fixes without downloading them by hand.
- **Carries a token:** no
- **Code:** `src/main/services/updater.ts`, `src/main/services/mac-updater.ts`

### Interface translation (`translation`)

- **To:** translate.googleapis.com, api.mymemory.translated.net
- **What:** Sends the sentences of the app's interface to free machine translators, never your projects, tasks or code, and checks whether the internet is reachable.
- **When:** Only when the chosen interface language is not one of the twelve built-in languages and the translation is not in the cache yet.
- **Why:** To show the interface in another language. Once downloaded, the translation works without a network.
- **Carries a token:** no
- **Code:** `src/main/services/i18n.ts`

### Themes from Open VSX (`theme-market`)

- **To:** open-vsx.org
- **What:** Searches an open extension registry for themes and downloads the one you choose. The extension's code never runs.
- **When:** When you search the theme catalogue and when you click to install a theme.
- **Why:** So that you can use a VS Code theme without installing the editor.
- **Carries a token:** no
- **Code:** `src/main/services/themes.ts`

### ACP Agent Registry (`acp-registry`)

- **To:** cdn.agentclientprotocol.com
- **What:** Fetches the list of Agent Client Protocol agents with their source and install command preview (read-only text only). No script ever runs automatically.
- **When:** Only when you open the ACP agents list in Settings or in the New session dialog.
- **Why:** So you can choose agents that speak the Agent Client Protocol.
- **Carries a token:** no
- **Code:** `src/main/services/acp/registry.ts`

### Editor extension (`editor-extension`)

- **To:** your editor's extension marketplace
- **What:** Runs the editor's command (code, cursor, windsurf) with --install-extension. The editor itself downloads the extension from its marketplace.
- **When:** Only when you click to install an extension in the editor.
- **Why:** To install an extension without opening the editor.
- **Carries a token:** no
- **Code:** `src/main/services/themes.ts`

### Task trackers (`trackers`)

- **To:** the address of each tracker added in Settings, and for Linear files also uploads.linear.app
- **What:** Reads and changes tasks in a tracker you added yourself: the list, details, comments, statuses and time spent, and when a task is started also its attachments into the task folder. The token goes only to that tracker, in the request header. Skribly Tracker at a localhost address does not leave the computer. It sends the screenshots of the e2e test report to GitLab, Jira, Redmine or Linear only when you confirm the comment with them. Linear keeps uploaded files on uploads.linear.app: the app sends the file there to the address Linear gave in its answer, without the Linear token.
- **When:** When you open tasks, pick a task, comment, change a status or test the connection in Settings. While the "Watch trackers for changes" switch is on, also in the background: every 30 s while the window has focus, every 5 min while it is visible without focus, never while it is hidden; the request asks only for tasks changed since the last check.
- **Why:** So that the agent gets the text of the task and you do not have to retype it.
- **Carries a token:** yes, only to the server named above
- **Code:** `src/main/services/trackers/http.ts`, `src/main/services/trackers/skribly.ts`

### Agent sessions in Skribly Tracker (`tracker-sessions`)

- **To:** the address of your Skribly Tracker added in Settings
- **What:** Sends agent session state, plan updates, and STATE.md hand-off text (up to 64 KiB) to a Skribly Tracker issue. Off by default for every project. When you switch on the work record separately, it also sends the number of tokens and the cost by the app's price table, the hash of AGENTS.md, and the agent's questions with your answer. Of a question and its command only plain words and the names of known programs, subcommands and options are sent; values, paths and addresses are hidden. When you separately switch on taking messages from the issue page, also off by default, it reads, while an agent pane runs, the changes of the sessions of that task every 20 s, and every 60 s while the window is hidden, to show the messages people wrote to the session. The agent gets such a message only after you click. It also adds links to the pushed branch, its commits and the pull request to the task: the repository address, the branch name, the commit ids and the address of the pull request.
- **When:** Only when you enable session reporting for a project and start a task linked to Skribly Tracker.
- **Why:** So the team can see agent session progress and waiting states without copying notes.
- **Carries a token:** yes, only to the server named above
- **Code:** `src/main/services/tracker-sessions.ts`

### Git accounts and activity (`git-hosts`)

- **To:** api.github.com, gitlab.com, codeberg.org, bitbucket.org, dev.azure.com or the address of your own Git server
- **What:** Asks the Git server you connected for your account, e-mail addresses, list of repositories and contribution calendar.
- **When:** When you connect an account, open the list of repositories to clone or open the activity card.
- **Why:** To show repositories to clone and your activity from several servers in one place.
- **Carries a token:** yes, only to the server named above
- **Code:** `src/main/services/vcs.ts`

### Cloning a repository (`git-clone`)

- **To:** the server of the repository you point to
- **What:** Runs git clone (or gh repo clone) for the repository you pointed to. If you have connected an account of that server, its token is used only for that clone.
- **When:** Only when you click to clone.
- **Why:** To add a project without a terminal.
- **Carries a token:** yes, only to the server named above
- **Code:** `src/main/services/vcs.ts`

### Pushing and pulling changes (`git-sync`)

- **To:** the server the project's origin points to
- **What:** Runs git push and git pull --ff-only in the project folder, with whatever git has set up (SSH keys, a credential manager). The app passes no token here.
- **When:** Only when you click push or pull in the code view.
- **Why:** To sync a branch without a terminal.
- **Carries a token:** no
- **Code:** `src/main/services/git.ts`

### Message to a remote Claude Code chat (`cloud-chats`)

- **To:** the Anthropic servers the claude command connects to
- **What:** Runs claude -p --cloud with the id of a chat you added in the agent panel and passes it the message you typed. The claude command signs in by itself; the app does not read its token.
- **When:** Only when you send a message to a chat in the Remote tab.
- **Why:** To write to a chat that runs in the cloud without going to the browser.
- **Carries a token:** no
- **Code:** `src/main/services/claude-sessions.ts`

### Skills repository (`skills-sync`)

- **To:** github.com/skribly/agent-skills or the address from Settings
- **What:** Clones the skills repository into the app's data folder or updates it (git pull --ff-only).
- **When:** When you click to download or sync the skills repository in Settings.
- **Why:** So that the skills for agents are on disk and up to date.
- **Carries a token:** no
- **Code:** `src/main/services/skills.ts`

### Pull requests and merge requests through gh and glab (`pull-requests`)

- **To:** github.com (through the GitHub CLI) or a GitLab server (through the GitLab CLI)
- **What:** Runs GitHub CLI: checks the login, lists open and recently merged pull requests, reads one, sends a review, merges, turns auto-merge on or off, reverts a merge, changes the base, rebases, merges or rebases a stack, checks out a branch and creates a pull request for the current branch. It uses the login that gh already has; the app does not pass a token to anyone else. When gh has several accounts, it checks which one can reach the repository and gives that account's token only to the gh process. Improving the title and body with an agent, on request, goes straight to the chosen agent, like improving a commit message. When there is no origin yet, it creates a remote repository on GitHub after a confirmation and sets it as origin. In a project whose origin is on GitLab it runs GitLab CLI instead: checks the login, looks for an open merge request on the current branch and creates one, with the login that glab already has. A pull request or merge request can be opened as a draft; for an open one it changes the title and description and marks a draft ready for review. A review tour, on request, reads the pull request diff through gh and passes it to the chosen agent without permission to edit. On request it lists the build artifacts of a pull request: name, size and expiry date.
- **When:** When you open the changes or the pull request list of a project whose origin is on GitHub, and after you click create, open, review, check out, merge, auto-merge, revert, change the base, rebase or merge a stack of pull requests. With settling after a merge switched on, also every 10 minutes while a window is visible. It reads the artifacts only after you click their button.
- **Why:** So you can browse, review, merge, revert, stack and create pull requests straight from the Code view.
- **Carries a token:** no
- **Code:** `src/main/services/github.ts`, `src/main/services/gitlab.ts`, `src/main/services/session-settle.ts`, `src/main/services/pr-artifacts.ts`, `src/main/services/gh-account.ts`

### gh and glab login (`cli-login`)

- **To:** github.com or the GitLab server you choose
- **What:** Runs gh or glab auth status, which ask the server whether the login stored in them is still valid.
- **When:** When you open the window for connecting a Git account.
- **Why:** To offer the login you already have instead of asking for a token.
- **Carries a token:** no
- **Code:** `src/main/services/vcs.ts`

### Claude Code plugins (`claude-plugins`)

- **To:** the Claude Code plugin marketplace
- **What:** Runs claude plugin list --available and claude plugin install; Claude Code itself downloads from the plugin marketplace. Without network the catalog comes from the local settings files.
- **When:** When you open the Plugins view and when you click to install a plugin.
- **Why:** To show plugins to choose from and install them without leaving the app.
- **Carries a token:** no
- **Code:** `src/main/services/integrations.ts`

### MCP server test (`mcp-test`)

- **To:** the address of the MCP server from the agent's configuration
- **What:** Sends two requests to the MCP server you picked: the greeting and the list of tools. The headers from the agent's configuration go with them, and Skribly neither shows nor saves them.
- **When:** Only when you click “Test” on one server with an address, after the address is shown to you. A local address (localhost) works with the network switched off too.
- **Why:** To check that the server answers and which tools it has before an agent uses it.
- **Carries a token:** yes, only to the server named above
- **Code:** `src/main/services/mcp-health.ts`

### Docker images (`docker-pull`)

- **To:** the image registries named in the compose file
- **What:** Runs docker compose up or pull, and Docker downloads images from the registries named in the compose file.
- **When:** Only when you click to start a compose project or to pull its images.
- **Why:** To bring up a project's environment without a terminal.
- **Carries a token:** no
- **Code:** `src/main/services/docker.ts`

### WCAG and SEO page audit (`web-audit`)

- **To:** the address you give
- **What:** Loads the given address in a hidden window and, for the SEO audit, also checks robots.txt, the sitemap and up to 25 internal links.
- **When:** Only when you run a page audit.
- **Why:** To check a running page of the project.
- **Carries a token:** no
- **Code:** `src/main/services/audits/web.ts`

### Dependency audit (OSV) (`osv-audit`)

- **To:** api.osv.dev
- **What:** Sends the names and versions of the packages in the project's lock files to the OSV vulnerability database. The project's code is not sent.
- **When:** Only when you run the security audit of a project that has lock files.
- **Why:** To find known vulnerabilities in dependencies.
- **Carries a token:** no
- **Code:** `src/main/services/audits/security.ts`

### Tool installation (`tool-install`)

- **To:** whatever the command contains: brew, winget, npm, curl and others
- **What:** Runs, in a hidden terminal, the install command the window showed (for example brew install gh or npm install -g). The command downloads from the network, not the app.
- **When:** Only when you click to install, log in, or update an agent CLI. When automatic CLI updates are switched on, the update command also runs by itself, in the background.
- **Why:** To install or update an agent or a tool without retyping the command.
- **Carries a token:** no
- **Code:** `src/main/services/install.ts`, `src/main/services/cli-auto-update.ts`

### Agent sign-in check (`agent-login`)

- **To:** the server of the agent's maker, if its CLI asks it
- **What:** Asks the agent's CLI whether you are signed in: claude auth status, codex login status, cursor-agent status or agy login --status. The app does not see the token and makes no network call itself.
- **When:** Once, after an agent is installed from the app.
- **Why:** To open the sign-in right after the install, but only when it is needed.
- **Carries a token:** no
- **Code:** `src/main/services/agent-login.ts`

### Agent CLI updates (`agent-cli`)

- **To:** registry.npmjs.org
- **What:** Asks the public npm registry whether an installed agent CLI (the package from the install command) has a newer version. It sends no token and no project data.
- **When:** When you open agent settings or the new-session window, at most every few hours, and only when the CLI was installed with npm. With automatic CLI updates switched on, also in the background while a window is visible.
- **Why:** To show that a newer version is available and to offer the agent’s update command.
- **Carries a token:** no
- **Code:** `src/main/services/cli-update.ts`

### Plugins from extensions (`plugins`)

- **To:** only the hosts a plugin declares in its manifest and you allow
- **What:** An enabled plugin may send an https request only to a declared and granted host. The app does not follow a redirect, and it refuses every other request of the plugin and writes it to the plugin's log.
- **When:** Only when an enabled plugin asks for it, for example after you click one of its commands.
- **Why:** So that a plugin you built can read data from a service you chose.
- **Carries a token:** no
- **Code:** `src/main/plugin-host/app.ts`

### Fork of the agent (deeper changes) (`agent-fork`)

- **To:** github.com/skribly/agent, the npm registry (registry.npmjs.org) and github.com through the GitHub CLI
- **What:** When you ask, it clones the public repository skribly/agent into the app's data folder (or adds a worktree and the branch fork/<name> in your clone) and fetches its develop when you make a change. Building runs npm ci, which downloads packages from the npm registry. Pull request draft: the GitHub CLI checks the login and the push right, makes your fork of skribly/agent if needed, git pushes the branch with the credential from gh, and gh creates the pull request draft. It uses the login gh has; the app passes no token.
- **When:** Only after you click clone, create a change, build or create the pull request draft in the Deeper changes part of the Extend the agent page.
- **Why:** So that a deeper change of the app can be made and tried in a separate development build and proposed as a pull request draft.
- **Carries a token:** no
- **Code:** `src/main/services/agent-fork.ts`

### ECB exchange rates (`ecb-rates`)

- **To:** www.ecb.europa.eu
- **What:** Downloads the free daily reference rates file of the European Central Bank (no key). Sends nothing.
- **When:** Only when you switch on the daily ECB rate in Settings → Cost: at most every 12 hours, when cost is opened.
- **Why:** To show the estimated cost of tokens in your currency.
- **Carries a token:** no
- **Code:** `src/main/services/cost.ts`

### Model for short text (`short-text`)

- **To:** only an address on this computer that you enter in Settings → Agents (for example a local Ollama or LM Studio)
- **What:** Sends the first question and the first answer of a chat, each cut to 600 characters, to an OpenAI-compatible /chat/completions endpoint and receives a short title. It sends no key. Your own instruction for titles, if you write one, is sent with them.
- **When:** Only when you enter an address and a model, once per chat, after the agent's first answer.
- **Why:** To give a chat a title without spending an expensive agent on it.
- **Carries a token:** no
- **Code:** `src/main/services/short-text.ts`

### Images in the content of the app window (`page-images`)

- **To:** the servers of the images that the shown content points to (images in Markdown, README badges, avatars)
- **What:** The app window loads the remote images that the shown content points to: an image in the Markdown of a task or a skill, a badge in the README preview, an avatar. The server of each such image sees your IP address and when you open the text. While the switch “No network calls by the app” is on, the app cancels every such request to an address off this computer and those images do not load.
- **When:** Only while the switch is off, when shown content has an image from outside this computer.
- **Why:** So that the content looks the way its author wrote it.
- **Carries a token:** no
- **Code:** `src/main/window-security.ts`

## Folders outside the data folder

### Permission policy (`agent-policy`)

- **Where:** ~/.skribly/policy.json, policy.json in the app data directory, .skribly/policy.json in the project (or a parent folder up to the git root)
- **Access:** read and write
- **What:** Reads the policy files that cap permission modes and selected agent settings. It writes only the file in the app data directory when you save the machine policy in Settings. It does not change the team file in the repository.
- **When:** When you open the command guard settings, start a chat or change the permission mode.
- **Why:** So a machine or a team can impose a permission ceiling that cannot be loosened in other settings.
- **Code:** `src/main/services/agent-policy.ts`

### Agent sessions (`agent-sessions`)

- **Where:** ~/.claude/projects, ~/.codex/sessions, ~/.copilot/session-state (or the folders named by CLAUDE_CONFIG_DIR, CODEX_HOME, COPILOT_HOME)
- **Access:** read only
- **What:** Reads the agents' session files to count tokens, to resume a session of the same agent and to show the session history. For the history it reads only the start of each file: the id, the start time, the folder, the branch and the first line of the first message, and for Claude Code also the name of the session from the end of the file. The first line is shown only in the history window, in the chat list of the agent panel and in the Agent work view and goes neither to a command nor to the network. It changes nothing in these files. If you turn on “Load earlier messages” in Settings → Privacy and network (off by default), opening a history session as a chat also reads the end of that one file and shows the last messages in the chat; they never reach the network or the logs. With “Search in messages” on in the history window (off by default), a search also reads the content of the listed files and shows the part of the message with the hit in that window, with keys masked; it stores nothing and sends nothing to the network or the logs. The Agent work view, when you open it, reads the messages, changed files, approvals, times and the last answer from these files (the files of sub agents too), and the list of commits from git in the folder of the session; it shows them with keys masked, keeps them in memory until the app closes, stores nothing and sends nothing to the network or the logs.
- **When:** Only after one-time consent for the agent (Settings → Privacy and network): when you open the token chart, the usage board or the session history, when you resume a session, and also after an agent's turn, so that the status bar and the tray show today's use.
- **Why:** To show usage and the list of past sessions, and to resume them without a database of its own.
- **Code:** `src/main/services/usage.ts`, `src/main/services/native-sessions.ts`, `src/main/services/session-history.ts`, `src/main/services/history-search.ts`, `src/main/services/agent-work.ts`

### Open agent sessions (`open-sessions`)

- **Where:** ~/.claude/projects, ~/.codex/sessions (or the folders from CLAUDE_CONFIG_DIR, CODEX_HOME)
- **Access:** read only
- **What:** Reads the new lines in the session file of a Claude Code or Codex session that is working in a terminal right now: the names of the changed files, the commands and whether they went through. It keeps them only in memory, until the next turn of that session, and shows them only in the app window. Nothing goes to the disk, the network or the logs, and the session files are not changed.
- **When:** Only after you allow reading the history of that agent: a few seconds after its terminal printed something, while the app window is visible, and once after the end of a turn. It does not read sessions on other machines.
- **Why:** To warn you when two sessions change the same files or an agent keeps repeating a command that fails.
- **Code:** `src/main/services/session-watch.ts`, `src/main/services/session-tail.ts`

### Agent configuration (`agent-config`)

- **Where:** ~/.claude.json, ~/.claude/settings.json, ~/.claude/plugins, ~/.codex/config.toml, ~/.cursor/mcp.json, ~/.gemini/settings.json and .claude, .cursor, .gemini in the project
- **Access:** read and write
- **What:** Reads the agents' configuration (MCP servers, plugins). It changes it only after your confirmation: when an MCP server is switched on or off, when a server is added from the Extensions tab and when one entry is copied to another agent, which first puts a copy of the file beside it.
- **When:** When you open plugins and MCP and after you confirm a change.
- **Why:** To manage the MCP servers of all agents in one place.
- **Code:** `src/main/services/integrations.ts`, `src/main/services/mcp-health.ts`

### Agent sign-in check (`agent-login-files`)

- **Where:** ~/.grok/auth.json, ~/.gemini/oauth_creds.json
- **Access:** read only
- **What:** Only checks whether the sign-in file of Grok Build or Gemini CLI exists. It does not open the file or read what is in it.
- **When:** Once, after an agent is installed from the app.
- **Why:** To open the sign-in right after the install, but only when it is needed.
- **Code:** `src/main/services/agent-login.ts`

### Your own Skribly server in an agent's configuration (`session-mcp`)

- **Where:** ~/.claude.json, ~/.codex/config.toml, ~/.copilot/mcp-config.json, ~/.qwen/settings.json, ~/.gemini/settings.json, ~/.cursor/mcp.json, ~/.config/amp, ~/.config/opencode, ~/.config/goose (or the folders of CLAUDE_CONFIG_DIR, CODEX_HOME, COPILOT_HOME, XDG_CONFIG_HOME) and their counterparts in the project
- **Access:** read only
- **What:** Checks whether the agent's configuration already has the Skribly MCP server. It changes nothing there: the server for one session is handed to the agent at the start, from a file in the app's data folder.
- **When:** When an agent session starts, only if you turn on the Skribly MCP server in Settings → Experimental.
- **Why:** So every session has the same tools while your own entry stays as it is.
- **Code:** `src/main/services/session-mcp.ts`

### Agent command guard (`agent-guard`)

- **Where:** ~/.claude/settings.json, ~/.codex/rules/skribly.rules, ~/.config/opencode/opencode.json (or the folders from CLAUDE_CONFIG_DIR, CODEX_HOME, XDG_CONFIG_HOME)
- **Access:** read and write
- **What:** Only when you turn the guard on in Settings yourself and confirm the list of files: it adds rules that ask before dangerous commands (and the command groups you chose to run without asking) to the configuration of Claude Code, Codex and OpenCode, and the hook script to its own data folder. Before the first change to a file it keeps a copy in the data folder, records what it added in a ledger, and when the guard is turned off it removes exactly those entries. It does not change your own entries.
- **When:** Only after you confirm in Settings, when you change the groups and when you turn the guard off.
- **Why:** So that agents always ask before deleting files, force pushing, publishing and other dangerous commands.
- **Code:** `src/main/services/agent-guard.ts`, `src/main/ipc.ts`

### Agent state hooks (`agent-hooks`)

- **Where:** ~/.claude/settings.json (or the folder from CLAUDE_CONFIG_DIR), ~/.gemini/settings.json (or the folder from GEMINI_CLI_HOME) and ~/.codex/hooks.json (or the folder from CODEX_HOME)
- **Access:** read and write
- **What:** Only when you turn on hooks in Settings → Sessions & control yourself and confirm: adds one entry per event to the hooks key that run a script from the app's data folder, and keeps a copy of the file in the data folder before the first change. Removing takes out exactly those entries; your own hooks are not changed.
- **When:** Only after confirmation in Settings, when turning hooks on and removing them.
- **Why:** So that the agent itself reports work, permission requests and the end of a turn.
- **Code:** `src/main/services/agent-hooks.ts`, `src/main/ipc.ts`

### Subscription limits (`plan-limits`)

- **Where:** ~/.claude/settings.json and the newest file in ~/.codex/sessions (or the folders from CLAUDE_CONFIG_DIR, CODEX_HOME)
- **Access:** read and write
- **What:** Only when you install the recorder yourself in Settings → Cost and confirm: it sets Claude Code's statusLine to a script in the app's data folder, copies the file first, and remembers your own status line and keeps running it. The script saves only the percentages and reset times of the 5-hour and weekly limits in the data folder. Removing it restores the previous status line. For Codex it reads the end of the newest session file, only after you allow reading its history, and changes nothing there.
- **When:** Install and removal only after a confirmation; reading when the window opens and every 3 minutes while the window is visible, if the limits in the title bar are on; also reading the saved Claude limits from the app's own data folder before an automatic start of Claude, when pausing at a low limit is on.
- **Why:** So the Claude and Codex subscription limits show in the title bar without switching to the terminal.
- **Code:** `src/main/services/plan-limits.ts`, `src/main/services/limit-brake.ts`, `src/main/ipc.ts`

### Agent commands and skills (`agent-commands`)

- **Where:** .claude/commands, .claude/skills, .agents/skills, ~/.claude/skills, ~/.agents/skills, ~/.codex/skills, ~/.codex/prompts, ~/.cursor/commands, ~/.cursor/skills, ~/.gemini/commands, ~/.gemini/skills, ~/.copilot/skills, ~/.config/opencode and their counterparts in the project
- **Access:** read only
- **What:** Reads the agents' commands and skills to show them and to insert them into a pane.
- **When:** When you open the agent's command suggestions in a pane, and when you type a colon in the message field.
- **Why:** So that you can see what the agent can do in this project.
- **Code:** `src/main/services/agent-tools.ts`, `src/main/services/local-skills.ts`

### Project folders (`project-folders`)

- **Where:** the project folders you added and the folder you chose for cloning
- **Access:** read and write
- **What:** Reads the project's files, its git state and its documentation. It writes only what you do yourself: a file edit, stage and commit, a branch change, a repository clone, the .skribly folder (tasks, team extensions), .cursor/rules and skills in .claude/skills and .agents/skills.
- **When:** When you work in a project.
- **Why:** These are your projects: that is what the app is for.
- **Code:** `src/main/services/projects.ts`, `src/main/services/files.ts`, `src/main/services/git.ts`, `src/main/services/additions-store.ts`, `src/main/services/vcs.ts`

### Worktree folders (`worktrees`)

- **Where:** ~/.skribly/worktrees or the folder from Settings
- **Access:** read and write
- **What:** Creates and removes separate working copies (git worktree) for tasks and agents. The Worktrees view reads the state of every tree with local git, without the network, and removes only a clean tree that is merged or pushed, after you confirm, without deleting the branch. It also merges on trial the trees that changed the same files and removes the temporary files of the trial at once.
- **When:** When you start a task in its own worktree, when you open the Worktrees view and when you remove a tree.
- **Why:** So that agents do not edit the same files at once.
- **Code:** `src/main/services/worktrees.ts`, `src/main/services/worktree-board.ts`, `src/main/services/worktree-conflicts.ts`

### Local API file (`control-file`)

- **Where:** ~/.skribly/control.json
- **Access:** write
- **What:** Writes the port and a random token of the local API, readable by the owner only. The skribly command reads this file.
- **When:** At every start of the app while the local API is on.
- **Why:** So that the skribly command knows where to connect.
- **Code:** `src/main/services/control.ts`

### skribly command (`cli-shim`)

- **Where:** ~/.local/bin/skribly or %LOCALAPPDATA%/Skribly/bin
- **Access:** write
- **What:** Writes a small script that runs the skribly command.
- **When:** Only when you click to install the skribly command.
- **Why:** So that agents and you can call skribly from a terminal.
- **Code:** `src/main/services/cli-shim.ts`

### Editor extensions (`editor-extensions`)

- **Where:** ~/.vscode/extensions, ~/.cursor/extensions, ~/.windsurf/extensions, ~/.vscode-oss/extensions
- **Access:** read only
- **What:** Reads themes from the installed editor extensions: JSON files only, the extensions' code never runs.
- **When:** When you open the theme picker.
- **Why:** So that you can use a theme you already have in your editor.
- **Code:** `src/main/services/themes.ts`

### Code folders for activity (`activity-folders`)

- **Where:** ~/Developer, ~/Projects, ~/code and other folders you point to
- **Access:** read only
- **What:** Looks for git repositories and reads their commit history to draw the activity calendar. It changes nothing.
- **When:** When you open the activity card and after the list of folders changes.
- **Why:** To show your work from all your repositories.
- **Code:** `src/main/services/activity.ts`

### Downloads from Claude Design (`design-downloads`)

- **Where:** ~/Downloads/Skribly Design
- **Access:** write
- **What:** Saves files downloaded from claude.ai in the Claude tab (an export from Claude Design).
- **When:** Only when you download a file in that tab yourself.
- **Why:** So that downloaded files are in one known place.
- **Code:** `src/main/services/integrations.ts`

### Update package (`update-package`)

- **Where:** the system's temporary folder (skribly-update-…)
- **Access:** write
- **What:** Downloads and unpacks the new version and, after the app quits, replaces the app bundle (macOS).
- **When:** When updates are on and a newer version exists.
- **Why:** To install an update without copying it by hand.
- **Code:** `src/main/services/mac-updater.ts`

### Tool install locations (`tool-locations`)

- **Where:** PATH, ~/.local/bin, /opt/homebrew/bin, /usr/local/bin, ~/.claude/local, the editors' extension folders, Docker paths
- **Access:** read only
- **What:** Looks for the programs of agents, git, gh, docker and editors. It only checks that they exist and asks them for their version.
- **When:** At start and when you open the agents view.
- **Why:** To show which agents you already have.
- **Code:** `src/main/env.ts`, `src/main/services/agents.ts`, `src/main/services/cursor.ts`, `src/main/services/docker.ts`

### Other tools' files (import) (`other-tools`)

- **Where:** ~/.local/state/herdr-core, ~/.config/herdr-core, ~/.config/herdr-app/shared.json, ~/.config/herdr/session.json, ~/.claude.json, ~/.claude, ~/.codex, ~/.cursor, ~/.gemini, ~/.config/opencode, ~/.copilot
- **Access:** read only
- **What:** Reads Herdr files (spaces, tabs, terminals) and the rules, commands, skills and MCP entries of the agents, to show a preview of what can be imported. It changes nothing in them, reads no values of environment variables and no files outside the home folder, and sends nothing.
- **When:** Only when you open Settings, Import and export, and click Preview.
- **Why:** So you do not have to rebuild by hand what you already built in other tools.
- **Code:** `src/main/services/transfer/service.ts`, `src/main/services/importers/files.ts`, `src/main/services/importers/herdr-app.ts`, `src/main/services/importers/herdr-terminal.ts`, `src/main/services/importers/agent-files.ts`

### Export archive and import backups (`transfer-archive`)

- **Where:** the archive file you choose, and the backups folder in the app's data folder
- **Access:** read and write
- **What:** Writes a ZIP archive with your data where you choose, and reads an archive you choose. On import it copies the data it replaces into the backups folder.
- **When:** Only after you click Export or Import selected.
- **Why:** So you can move your data to another computer and undo an import.
- **Code:** `src/main/services/transfer/service.ts`, `src/main/services/transfer/archive.ts`

### Copy of the reviewed plugin (`plugin-review-copy`)

- **Where:** a new temporary folder of the system (skribly-plugin-…)
- **Access:** read and write
- **What:** When you enable a plugin, writes the reviewed version of its files from the plugin's history into a new temporary folder, reads the manifest and the digest of the files from it and then deletes that folder at once.
- **When:** Only when you enable a plugin on the Extend the agent page.
- **Why:** So that exactly the version you reviewed is enabled, not files that may have changed in the meantime.
- **Code:** `src/main/services/plugin-git.ts`

### Run folder of a plugin's code (`plugin-code-run`)

- **Where:** a new temporary folder of the system (skribly-plugin-run-…)
- **Access:** read and write
- **What:** When you run a plugin's tests or let the agent run its code, the app creates a new temporary folder that serves that run in the sandbox as its home and temporary folder (with the npm cache), and deletes it as soon as the run ends.
- **When:** Only when you run a plugin's tests or agree to run its code during a build.
- **Why:** So the plugin's code cannot see your home folder and leaves no files outside its own folder.
- **Code:** `resources/hooks/plugin-sandbox.mjs`, `src/main/services/plugin-git.ts`

### Empty folder for short texts (`text-only-run`)

- **Where:** a new system temporary folder (skribly-text-…)
- **Access:** read and write
- **What:** When Antigravity writes a short text for you, such as a commit message, it runs in a new empty folder, which is removed right after the answer.
- **When:** When you ask Antigravity for a commit message, a pull request description, a tour of the changes or a suggestion for the next message.
- **Why:** So that Antigravity cannot change project files while it does this, because it has no mode that only answers.
- **Code:** `src/main/services/headless.ts`

### Pane start folder (`pane-start`)

- **Where:** the project folder or your home folder
- **Access:** only the start folder of a pane
- **What:** A pane and the install terminal start in the project folder or, when there is none, in your home folder. What the program in a pane does there is up to that program.
- **When:** When you open a pane or start an installation.
- **Why:** So that a pane starts where you work.
- **Code:** `src/main/services/pty.ts`, `src/main/services/install.ts`

### Pane processes and the machine's memory (`pane-processes`)

- **Where:** the system process list (ps, lsof, ss, netstat or PowerShell), /proc/meminfo, vm_stat
- **Access:** read only
- **What:** The Resources view reads the memory, processor share and ports of the processes in the trees of the app's panes and the machine's free memory and swap, with the system's own tools, without the network. It writes nothing and sends nothing. It stops one process of a pane's tree only after you confirm. It also reads the free space of the disk that holds the home folder.
- **When:** Every 3 seconds, only while the Resources view is open and the window is visible.
- **Why:** So you can see which agent takes the machine's memory.
- **Code:** `src/main/services/resources.ts`

## Local ports

### Local control API (`control-api`)

- **Address:** 127.0.0.1, random port
- **What:** An HTTP server on the loopback address only. The port and a random token are in ~/.skribly/control.json, readable by the owner only. The skribly command and the MCP server use it to start and query agents.
- **When:** From the start of the app, while "Local control API" is on.
- **Why:** So that an agent can start another agent and wait for its result.
- **Code:** `src/main/services/control.ts`

### DevTools Protocol port (`browser-share`)

- **Address:** 127.0.0.1, the port from Settings (9333 by default)
- **What:** The Chromium debugging port through which agents drive the browser preview. It has no authentication: any program on this computer can reach it.
- **When:** Only when you turn on sharing the browser with agents, from the next start of the app.
- **Why:** So that an agent can view and operate a page in the preview.
- **Code:** `src/main/index.ts`

### Remote view on the local network (`remote-view`)

- **Address:** this computer's private IPv4 addresses, random port
- **What:** An HTTP server that shows the chat threads and terminal panes in a phone or computer browser on the same local network and sends a message to a chat thread through the form on its page. It also answers the agent’s approval question in a terminal pane, through the choices on the pane’s page. Every link contains a random 32-byte token. A request whose Host header is not an address of this computer is refused, as is a GET with an Origin header and a POST that does not come from a page of this server. A guest link (/guest/…) shows only one shared thread and accepts message proposals, which the person at the computer sends or dismisses.
- **When:** Only when you turn it on in Settings → Sessions & control, until you turn it off or close the app. It is off after a restart.
- **Why:** So that you can follow the agents’ work from a phone while the app is open.
- **Code:** `src/main/services/remote-view.ts`

### Agent hook endpoint (`agent-hooks`)

- **Address:** 127.0.0.1, random port
- **What:** An HTTP server on loopback only that takes the pane id and the event name from the agent hook script. The port and this installation's secret are in agent-hooks/endpoint.json in the data folder, readable by its owner only; a request without the secret, with another Host header or with an Origin header is refused.
- **When:** Only when you turn on hooks in Settings → Sessions & control, from app start until you remove them.
- **Why:** So that “Waiting for you” and the end of a turn in a pane come from the agent itself, not from reading the screen.
- **Code:** `src/main/services/agent-hooks.ts`
