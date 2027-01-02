# Code map

The first sentence of the header comment of every source file, by folder.

## `src/main/`

Main process: window, tray, IPC, store and start-up.

- `browser-keys.ts`: The find shortcut pressed inside the page of a browser tab.
- `bus.ts`: Implements the main process event bus for broadcasting application events to renderer windows.
- `children.ts`: The child processes that must not outlive the app, and the one flag that says it is quitting.
- `cli-mode.ts`: The headless mode of the app binary: `<app> --skribly-cli <args>` runs the `skribly` command inside the app process, so the command needs no Node.js of its own while the RunAsNode fuse is off (.docs/adr/0001-cli-without-run-as-node.md).
- `env.ts`: Provides process environment and command execution helpers for the main process.
- `focus-wait.ts`: Waits for the person to come back to the app before it asks something in a native dialog.
- `fork-build.ts`: Tells a development build started through the fork path of "Extend the Agent" (src/main/services/agent-fork.ts) apart from every other start: an unpackaged app with SKRIBLY_FORK_BUILD=1, which the installed app sets when it starts a fork's own Electron on its own data folder.
- `index.ts`: Creates and manages the Electron application shell and its main window lifecycle.
- `ipc.ts`: Registers the Electron IPC handlers that expose the application API to the renderer.
- `legacy.ts`: Compatibility with the previous product name.
- `menus.ts`: Templates of the application menu and of the right-click menu of text (the tray menu is in tray-menu.ts).
- `open-target.ts`: Checks a path before the app opens it in an editor or with the system default app (openInEditor).
- `profile.ts`: Configures the Electron application profile and compatibility paths before startup.
- `sequential.ts`: This module runs asynchronous work over a list strictly one item after another.
- `session-windows.ts`: Agent sessions opened in a window of their own, at most one window per session.
- `shell.ts`: The shell that runs a command line a person wrote (the setup of a worktree, the check script of a schedule): the person's own shell, or `cmd.exe` on Windows.
- `startup.ts`: The order of the app's start, apart from Electron so tests can drive it with fakes.
- `store.ts`: This module provides the application data directory and JSON persistence helpers.
- `tray-menu.ts`: The menu of the icon in the macOS menu bar (the system tray on Windows and Linux), as one pure function.
- `ui-text.ts`: Translation of main process texts (tray, application menu, notifications, dialog titles).
- `window-security.ts`: The window security rules of the Electron security checklist (.docs/reference/electron-checklist.md) in one place.
- `window-show.ts`: Brings the main window forward from the tray, the tray menu and a second start of the app, each a step the person took; a question the app asks on its own never does (focus-wait.ts).
- `window-state.ts`: Remembers the size, position and maximised state of the main window in window-state.json of the data folder.

## `src/main/services/`

One module per feature of the main process.

- `activity.ts`: Collects and aggregates local Git activity for the dashboard and activity views.
- `additions-store.ts`: Plain-file store of the Extensions tab.
- `additions.ts`: Glue of the Extensions tab between the plain-file store and the rest of the app: the folder in the app's data folder, the agent registry that decides which agent scopes exist, the projects, the file dialogs, the MCP integration code and the terminals.
- `agent-fork.ts`: The fork path of "Extend the Agent" (.docs/adr/0005-extension-runtime-and-review.md, "Fork path"): deeper changes than a plugin can make, done in the Agent's own source.
- `agent-guard.ts`: The IO of the agent guard: it writes Skribly's rules into the configuration of other agents and takes exactly those rules out again.
- `agent-hooks.ts`: The IO of agent state from hooks (shared/agent-hooks.ts holds the events, the payload and the settings edit).
- `agent-login.ts`: The sign-in of the agents: the command that opens it and a check whether the person is signed in already, so an install can go straight on to the sign-in and skip it when it is not needed.
- `agent-policy.ts`: Reads the managed policy files and answers with the effective caps for a project folder.
- `agent-tools.ts`: Implements tools and command handling for running and tracking coding agent sessions.
- `agent-work.ts`: Reads what the agents did for the Agent work view: every session of one local day, and one whole session.
- `agents.ts`: Manages configured coding agents and their project-specific specifications.
- `antigravity-stream.ts`: Reads one line of `agy -p … --output-format stream-json` as chat events.
- `app-schedule.ts`: Schedules that start an agent, a pipeline or a task stage at a set time, or when a new issue or pull request appears.
- `approvals.ts`: The link between the places that answer an approval (the pane's buttons through IPC and the buttons of a system notification) and the sessions that own the screens.
- `attach-folder.ts`: Turns a mixed list of files and folders into the files that can be attached to a message.
- `attachment-preview.ts`: Reads one attached file for its preview in the window, read only.
- `attachment-tokens.ts`: Counts roughly how many tokens the files attached to a message add when the agent reads them, for the estimate above the message field (src/shared/cost-estimate.ts).
- `attention.ts`: Keeps the attention inbox of the main process: one small mark per agent session that needs the person.
- `auto-compact.ts`: Compacts a large Claude Code session by itself when Settings → Agents → "Kompaktuj sam" (autoCompact) is on.
- `browser-devtools.ts`: The developer tools of a page of the built-in browser, shown inside the window next to the page instead of in a window of their own, which on macOS covers a full-screen app.
- `chat-export.ts`: Saves one chat as a Markdown file in a place the person chooses in the system's save dialog.
- `chat-secrets.ts`: The secrets a person stores from the chat composer.
- `chat-shell.ts`: Runs a shell command typed in the chat composer in a terminal of the chat's folder and returns its output.
- `chat-stash.ts`: Stores half-written chat drafts (text and attachment paths) in the app data folder.
- `chat.ts`: Maintains chat messages and command state for agent sessions.
- `claude-sessions.ts`: What the claude command itself offers other programs about its sessions, used by the agent panel.
- `cli-auto-update.ts`: Updates the CLIs of installed agents by itself when Settings → Agents → "Aktualizuj CLI agentów automatycznie" (autoUpdateAgents, off by default) is on.
- `cli-shim.ts`: Creates compatibility command line shims for installed Skribly command names.
- `cli-update.ts`: Asks the public npm registry whether an installed agent's CLI has a newer version, then hands the UI the agent's own update command.
- `commit-context.ts`: Builds the context for a commit message suggestion and cleans the answer.
- `commit-diff.ts`: Reads what one commit of the local history changed: the list of its files and the two versions of one of them.
- `commit-rules.ts`: Reads the commit rules a repository states for itself, so a commit message suggestion can follow them: the commit related parts of AGENTS.md, CLAUDE.md and CONTRIBUTING.md, a commitlint configuration and .gitmessage.
- `commit.ts`: Prepares and applies Git commit proposals for project changes.
- `concurrency-pools.ts`: Live slots for named concurrency pools.
- `contained.ts`: Containment helper for the Extensions store: every read, write and removal under a trusted base folder walks from the base to the target one component at a time with lstat.
- `control.ts`: Runs the local authenticated HTTP control server for external Skribly commands.
- `cost.ts`: The cost side of the main process: the price table in force, the cost of today and of this month, the budget notifications and the optional daily rate of the European Central Bank.
- `cursor.ts`: Integrates project settings and commands with the Cursor editor.
- `dashboard.ts`: Builds the dashboard data shown by the renderer.
- `deep-link.ts`: Receives "Open in Skribly Agent" links (shared/deep-link.ts) from the operating system: `open-url` on macOS (registered synchronously in startApp() before will-finish-launching and app.whenReady() so cold-start links are captured), the arguments of a second start on Windows and Linux, and the arguments of the first start.
- `detect.ts`: Detects terminal status and activity from headless terminal output.
- `diff-notes.ts`: The store of notes on a diff, one list per project folder (a session's worktree is its own project folder).
- `diff-summary.ts`: Turns a unified diff into a text summary that fits a character budget.
- `docker.ts`: Manages Docker based development environments for projects.
- `docs.ts`: Manages project documentation generated or maintained by Skribly agents.
- `documents.ts`: The Documents view's reader: the README and the changelog at the top of the project, the Markdown files of the `.docs/` and `docs/` folders as a tree, and the decision records (the Markdown files of a folder named `adr`, also at the top or under `doc/`) with their number, title, status and date.
- `drag-out.ts`: Drags a file of a project out of the app into the file manager or another app.
- `extension-build.ts`: Builds a plugin from a wish (.docs/adr/0005-extension-runtime-and-review.md): writes the brief into the plugin's folder from the versioned template, commits it into the app's plugin repository, and starts one of the person's coding agents as a pane in that folder with the brief as its first prompt, under a guard: Claude Code gets a settings file of the build whose pre-tool hook (resources/hooks/extension-guard.mjs) allows edits only inside the folder and only the plugin's tests and reading commands (asking the person before it runs the plugin's code, and then running it through the OS sandbox runner of resources/hooks/plugin-sandbox-run.mjs; the rules file names the sandbox found when the build started, which the pane shows), project settings switched off (`--setting-sources user`, so a settings file the agent might plant in the folder is never read) and a fixed session id, so its cost is read from its own session file; Codex runs in its workspace-write sandbox with approvals on request, no network and no AGENTS.md read from the folder.
- `extension-migrate.ts`: Moves the app's own extension files forward after an update (.docs/adr/0005-extension-runtime-and-review.md, "Updates"), once at start, before the plugin service reads them: `extensions/plugin-grants.json` (format 1: a `version` and a `plugins` map; the format 0 of a hand-written or early file has the map without the version, or the plugins at the top level), `extensions/index.json` of the Extensions tab (format 2 has the per-project switches; a format 1 file gets an empty switch map, which is what the reader made of it anyway) and the layout of `plugin-repos/` (format 1, marked by `plugin-repos/layout.json`; the repositories themselves stay as they are).
- `extension-profiles.ts`: The extension profiles as the "Extend the Agent" view uses them (.docs/adr/0005-extension-runtime-and-review.md, "Profiles"), over the plain-file store of profiles-store.ts and the plugin service.
- `files.ts`: Provides project file browsing and file content operations for the renderer.
- `forge-pr.ts`: Chooses GitHub (gh) or GitLab (glab) for a project's origin remote and exposes one set of helpers to view or create a pull request or merge request (also as a draft), read the open one, change its title and description and mark a draft ready.
- `gh-account.ts`: Picks the GitHub CLI account for a repository when gh is signed in to several.
- `git.ts`: Provides Git repository inspection and command helpers for project services.
- `github.ts`: Integrates projects with the GitHub CLI and pull request and issue workflows, including a snapshot for watching a PR.
- `gitlab.ts`: Integrates projects with the GitLab CLI (glab) for merge requests.
- `harness.ts`: What the agents did today, for the status bar: the service behind harnessState and the harness:changed event.
- `headless.ts`: Runs coding agents in headless child processes and streams their chat output.
- `herdr.ts`: Herdr panel service: reads the Herdr terminal workspace manager through its command line as JSON.
- `history-consent.ts`: Stores and asks the per-agent consent that gates reads of an agent's history files.
- `history-search.ts`: Reads the session files of the history for words in their messages (Claude Code, Codex, Copilot CLI).
- `i18n.ts`: Manages application language settings and translation of renderer text.
- `install.ts`: Plans and executes installation of tools required by coding agents.
- `integrations.ts`: Manages external application integrations and their local configuration.
- `keep-awake.ts`: Keeps the computer from sleeping while agents work, when the setting keepAwake is on (src/shared/keep-awake.ts).
- `ledger-export.ts`: Exports the 90-day outbound network ledger to a user-chosen JSON or CSV file through the native save dialog.
- `ledger.ts`: Persistent 90-day outbound network ledger for Skribly Agent (W3-A-T21).
- `limit-brake.ts`: Shared main-process reader for the automatic limit brake.
- `limit-resume.ts`: Continues a session after its usage limit resets, when the person asked for it on the limit badge of that session.
- `local-skills.ts`: The skills found on this computer, for the colon list of the chat composer (shared/skill-colon-expand.ts): the skill folders of the agents in the folder of the chat first, then the ones in the home folder.
- `mac-updater.ts`: Checks for and applies application updates on macOS.
- `mcp-cost.ts`: The cost tools of `skribly mcp`: the cost of one local task, session by session, and the cost of today and of this month per agent.
- `mcp-health.ts`: The health check of the MCP servers that the agents have configured, and the copy of one server entry from one agent to another.
- `mcp-safety.ts`: Safe defaults for an MCP server the app writes into an agent's configuration.
- `measure.ts`: Measures the light-app budgets of `.docs/reference/budgets.md`, and only when the app is started with --measure (scripts/measure.mjs starts it that way five times).
- `merge-request.ts`: The "new merge request" address of a task: the origin remote of the project, the branch the task recorded in its meta.json and the draft the person has in front of them.
- `native-sessions.ts`: Stores and restores native agent session metadata for local projects.
- `network.ts`: The one place where the switch "no network calls by the app" is applied.
- `notices.ts`: Raises the operating-system notifications of agent sessions so that they respect attention.
- `opencode-provider.ts`: Sets up an OpenAI-compatible provider for OpenCode from Settings.
- `page-pick.ts`: Tells what is under a point, in a region or next to the element picked last on a page of the built-in browser, for the picking mode of the Browser view.
- `pane-changes.ts`: Reads the change preview of one terminal pane: git status and `git diff --numstat HEAD` of the pane's own working folder (its worktree when it has one), so the list is the pane's work and not the project's.
- `pipelines.ts`: Manages reusable project pipelines and their execution history.
- `plan-limits.ts`: The IO of the subscription limits in the title bar (shared/plan-limits.ts holds the shapes and parsers).
- `plan.ts`: The Plan view's reader: finds the plan files of a project by its path patterns (the project's settings, or the defaults `TODO.md`, `.docs/TODO.md`, `.docs/plan/**`, `docs/plan/**`), reads them and counts done and open checkboxes per file and per heading.
- `plugin-discovery.ts`: Finds the plugins installed in the app's data folder, the first part of the loader of the extension API (.docs/adr/0002-plugin-api.md).
- `plugin-git.ts`: The git history of a plugin's folder (.docs/adr/0005-extension-runtime-and-review.md): every enabled state is a commit, so a change can be shown against the last enabled state and rolled back.
- `plugin-grants-store.ts`: The person's switches for plugins: whether each plugin is enabled and which of its declared permissions are granted, kept in `plugin-grants.json` of the extensions folder in the app's data folder, never in a plugin's folder or a repository.
- `plugins.ts`: The plugins of the extension API as the app runs them (.docs/adr/0005-extension-runtime-and-review.md): discovery of `extensions/<name>/`, the person's switches and grants, and the running plugins.
- `pr-artifacts.ts`: Lists the build artifacts of a pull request through the GitHub CLI: the last commit of the pull request, the newest workflow runs of that commit and the files each of them left.
- `pr-text.ts`: Builds the prompt for an optional model-written pull request title and body, and reads a title and a body out of the model's answer.
- `pr-views.ts`: The saved views of the pull requests panel, kept in the app data folder.
- `pr-watch.ts`: Watches pull requests from a session: polls GitHub through `gh` only while a window is open, with no webhooks, and stops on merge, close, or a quiet streak.
- `production-error.ts`: From a grouped production error, rank a suspected commit range in the current project and start an agent or a draft pull request that describes the cause and a proposed fix.
- `profiles-store.ts`: Plain-file store of extension profiles.
- `project-read.ts`: Read-only views of one project for the MCP tools of `skribly mcp`: the project profile, the local tasks, one task, the sessions, the staged diff summary and the commit rules.
- `project-reader.ts`: Read-only access to the text files of one project for the Plan and Documents views.
- `project-rules.ts`: Merges the project's AGENTS.md into the TASK.md the app writes, for an agent that does not read AGENTS.md itself, so every agent starts from the same project rules.
- `projects.ts`: Manages the projects known to the Skribly application.
- `prompt-context.ts`: Feeds the prompt suggestions of the agent composer: the skills of a project and the context of the folder an agent works in.
- `pty.ts`: Manages pseudo terminals used for shells and coding agent sessions.
- `recent-work.ts`: The Recent work card: the tasks agents worked on during the last working day that had sessions, each with its last session and a recommendation (resume it, or start fresh from the state file when it is large and old).
- `remote-view.ts`: The remote view: an opt-in HTTP server on the local network that shows the chat threads and terminal panes of this computer in a phone or a browser, and sends a message to a chat thread.
- `repo-files.ts`: Lists the files of a Git repository for the file tree and for the search: tracked and new ones, without the ignored.
- `resources.ts`: Reads the memory, processor share and listening ports of the process tree of every pane of the app, and the free memory and swap of the machine, for the Resources view; and stops one process of a pane's tree after a check.
- `review-guide.ts`: Reads the review guide of a project: `.skribly/review-guide.md` or `.docs/review-guide.md`, or the default checklist when neither file is there.
- `review-marks.ts`: The reviewed marks of the review page, one set per project folder.
- `review-range.ts`: The changes between two points a person chose on the review page (shared/compare-range.ts): the folder now, a commit or the start of an agent's turn.
- `script-worker.ts`: Runs one script in a worker thread of the running app and collects its output.
- `search.ts`: This service searches project files with ripgrep or a Node based fallback.
- `second-review.ts`: Runs the review of a chat's changes by a second agent: collects what changed in the chat's folder since the base branch, or since the last commit when there is none or nothing differs from it, asks the chosen agent without the right to edit, and returns its remarks.
- `secrets-warning.ts`: The one warning shown on Linux when safeStorage has no password store and falls back to basic_text: tokens are then only obfuscated (or kept until the app closes), and the dialog says how to install a keyring.
- `selftest.ts`: The hidden start flag `--self-test-secrets`: the release workflow runs it on each packaged app (scripts/release-smoke.mjs) to prove that the system password store works through the asynchronous safeStorage API.
- `session-archive.ts`: The archive of terminal sessions, kept in session-archive.json in the app data folder.
- `session-folder.ts`: The working folders of sessions in the main process: which folders are gone, a fresh empty folder for work without a project, and the repair of a pane whose folder was missing when it started.
- `session-history.ts`: The session history: one list of the past sessions of the agents whose own session files the app can read (Claude Code, Codex, Copilot CLI), for every project, and the resume of one of them.
- `session-mcp.ts`: Decides which agent sessions of the app get the Skribly MCP server (Settings → Experimental → sessionMcp) and prepares it: the two files the flags of src/shared/session-mcp.ts point at live in `session-mcp/` of the data folder and name the app's own `skribly` command by its full path, so a chat, a pipeline or a kept pane finds it without the PATH of a new pane.
- `session-park.ts`: Keeps the pin, snooze, settled, group and order records of agent sessions in the main process.
- `session-settle.ts`: Settles finished agent sessions by itself when Settings → Sessions & control asks for it: after a chosen number of days without activity (settleAfterDays) or once the pull request of the session's branch is merged (settleMerged).
- `session-tail.ts`: Reads what was added to a session file of an agent since the last read.
- `session-watch.ts`: Watches what the agents do in their sessions and warns the person about two things while there is still time: two sessions that change the same files at once, and an agent that keeps running a command that keeps failing.
- `settings.ts`: This service defines application defaults and reads and writes user settings.
- `short-text.ts`: Calls the optional OpenAI-compatible endpoint for short text, set in Settings → Agenci, to give a chat a title.
- `skill-findings.ts`: Reads the findings files the agent-skills skills leave in a project: every `.skribly/findings/<skill>.json` of the project folder, at most 20 files of at most 256 KB each, parsed and checked by `sanitizeFindings`.
- `skills-cli.ts`: The one door of the main process to the agent-skills data of a project.
- `skills.ts`: This service reads skills from the configured agent skills repository.
- `skribly-skill.ts`: This service contains the Skribly skill instructions for coding agents.
- `start-queue.ts`: The background start queue: jobs that start agent sessions (batch estimates, resuming recent work) wait here and start a few at a time, so picking ten tasks does not open ten terminals at once.
- `system-certs.ts`: Trusts the system certificate store, so trackers and forges behind a company VPN or a TLS-inspecting proxy work.
- `task-drafts.ts`: The drafts of a task: estimate, comment, merge request and end-to-end test report text that a stage wrote into the task folder (`drafts/`).
- `task-e2e-shots.ts`: The screenshots of a task's end-to-end report (`drafts/e2e/` of the task folder, written by the e2e stage) and the comment that carries them to the tracker.
- `task-files.ts`: Files that sit next to a task: attachments downloaded from the tracker into `attachments/` and files the person added into `attachments/user/`.
- `task-labels.ts`: Stores the person's own labels of tasks in task-labels.json in the app's data folder (no secrets, no project folder, no tracker).
- `task-ledger.ts`: The ledger of terminals started from a task: which task, project and agent each one belongs to, and the id of the agent's own session once it is found.
- `task-lifecycle.ts`: Keeps the in-progress list short: archive a finished task, restore it, reset its state file or purge its folder.
- `task-merged.ts`: Sets a task's stage by itself when its branch has been merged into the project's base branch, so nobody has to click it by hand.
- `task-news.ts`: Joins starting a task with the agent's "only what's new" text.
- `task-stage.ts`: Starts one stage of a task (plan, implement per plan, review, end-to-end tests, estimate, comment draft, merge request draft) in a fresh agent session, and tells the renderer what it needs to suggest a model.
- `task-state-file.ts`: Reads and rewrites the STATE.md of a task folder through the containment helper: a task folder lives in a project that may come from a repository, so a link in the path, a STATE.md that is not a regular file or a path that leaves the project is refused and the caller skips the task.
- `task-tokens.ts`: The tokens of one task: its agent sessions (linked by shared/recent-work.ts and by the folder they ran in), each with its tokens by model, the effort the app started it with and the size of its conversation, and the advice to start fresh.
- `tasks.ts`: This service stores tracker tasks and their agent state in project directories.
- `tech-detect.ts`: Technology detection for the Extensions tab: reads the manifest files at the root of a project (package.json, composer.json, pyproject.toml, requirements.txt, go.mod, Cargo.toml, Gemfile, pom.xml, build.gradle, *.csproj) and a few marker files, and returns the technologies found with the entry that proved each one.
- `themes.ts`: This service discovers editor themes from installed extensions and Open VSX.
- `ticket-seen.ts`: The agent's "seen up to" marker and the "only what's new" text for it, kept in the task folder.
- `tracker-replies.ts`: Shows the answers people write on the issue page of Skribly Tracker under the pane of the agent they are for, in a project whose person switched exactly that on, and hands one over when the person at the app presses its button.
- `tracker-session-reporter.ts`: Posts agent session states and STATE.md hand-offs to Skribly Tracker agent sessions (W3-A-T18), using the client of tracker-sessions.ts.
- `tracker-sessions.ts`: Reports Skribly Agent session lifecycle, plans, and STATE.md handoffs to Skribly Tracker (W3-A-T18).
- `tracker-target.ts`: The Skribly Tracker the session of a task is reported to: the address and the token of the account chosen in the project's settings.
- `tracker-watch-core.ts`: The logic of the tracker watcher, with its storage and its tracker calls passed in, so a test runs it without Electron, files or a network.
- `tracker-watch.ts`: The tracker watcher of the app: the timer, the window state, the stored snapshots and the notification around the logic in tracker-watch-core.
- `tracker-work-links.ts`: Links the work of a task to its issue in the work graph of Skribly Tracker, for a project whose session reporting is on: the branch of the task, its commits and its pull request (or merge request).
- `tracker-work-records.ts`: Sends the work record of a pane's Tracker session (core ADR 0072): what the conversation used, the approvals answered with the app's buttons and the project rules in force.
- `tray-state.ts`: Collects the state behind the tray menu and tells the tray when it must be rebuilt.
- `turn-snapshots.ts`: The starts of the agents' turns, per working folder, for the "last turn" and "between two points" scopes of the review page.
- `ui-language.ts`: Display language in the main process.
- `updater.ts`: This service checks for application releases and manages downloaded updates.
- `usage-board.ts`: The usage board behind the usage window: token use per day, agent and project for a chosen period, and the statement of which agents could be measured at all.
- `usage.ts`: Token use of the coding agents, read from their own session files and cut into the user's local days.
- `user-languages.ts`: User languages: the translations a user added or fixed in Settings, "Translate the Agent".
- `vcs.ts`: This service manages Git hosting accounts, repositories, and contribution data.
- `visual-store.ts`: The screenshots of the visual regression check, kept in the app's data folder under `visual/<project>/`: one baseline per page and width (`<page>-<width>.png`, taken before a release) and the latest capture next to it (`<page>-<width>.after.png`).
- `window-capture.ts`: Lists the windows open on the desktop and saves a snapshot of one as an attachment of the draft.
- `window-text.ts`: Reads the on-screen text of a window snapshot with the system's own text recognition (ADR 0006, step 2), with no OCR library added.
- `work-feed.ts`: The door through which the parts that run agents tell the watch over sessions (session-watch.ts) what happens, without knowing it: a headless run of a chat or of a pipeline step says when it starts (with its folder, and a title when the interface has none for it) and ends and passes on each line of its JSON stream, and an ACP pane passes on each session/update.
- `worktree-board.ts`: Reads the worktrees of every project for the Worktrees view and removes one only after checking it again.
- `worktree-conflicts.ts`: Finds the worktrees of a project whose changes will conflict when they are merged, for the Worktrees view.
- `worktree-pool.ts`: Busy-folder detection and the pool of prepared worktrees.
- `worktrees.ts`: This service creates, lists, and removes Git worktrees for project agents.

## `src/main/services/audits/`

Security, WCAG and SEO audits.

- `rules.ts`: Defines offline audit rules and finding builders shared by project quality checks.
- `security.ts`: Runs security audits against a project and its Git metadata.
- `seo.ts`: Defines SEO audit rules for evaluating data collected from a project web page.
- `visual.ts`: The visual regression check of a project's key pages (local task "Visual regression after a deploy").
- `web.ts`: Runs browser based web audits for a project and collects page accessibility and SEO data.

## `src/main/services/trackers/`

Tracker clients behind one TrackerClient interface.

- `env.ts`: This service converts tracker accounts into agent session environment variables.
- `format.ts`: Pure conversions for trackers: Markdown to ADF (Jira Cloud v3) and to wiki notation (Jira Server v2), task keys and work time.
- `github.ts`: This module implements the GitHub issue tracker client.
- `gitlab.ts`: This module implements the GitLab issue tracker client.
- `http.ts`: This module provides HTTP requests and error formatting for tracker clients.
- `index.ts`: This module defines the tracker client interface and account management functions.
- `jira.ts`: This module implements the Jira Cloud and Jira Server tracker clients.
- `linear.ts`: This module implements the Linear issue tracker client through GraphQL.
- `redmine.ts`: This module implements the Redmine issue tracker client.
- `skribly.ts`: The Skribly Tracker adapter of the Agent's TrackerClient interface, built on createTrackerClient from @skribly/core/client.

## `src/main/services/importers/`

Imports from other tools and from the agents’ own files.

- `agent-files.ts`: Importer of what the agents themselves hold in the home folder, offered as extensions with the source file named: global rules (CLAUDE.md, AGENTS.md, GEMINI.md, Cursor rules, Copilot instructions), custom commands as prompts, skills (folders with SKILL.md) and MCP entries of Claude Code, Codex, Cursor, Gemini CLI, OpenCode and Copilot.
- `files.ts`: Read-only file access of the importers.
- `herdr-app.ts`: Importer of the Herdr desktop app (read only).
- `herdr-terminal.ts`: Importer of the Herdr terminal app (read only): ~/.config/herdr/session.json holds workspaces with a name, a working folder and tabs whose panes have a folder and a label such as "codex: docs".
- `index.ts`: The list of importers and the entry points the IPC layer calls.
- `layout.ts`: What the two Herdr importers share: turning a list of spaces (name, folder, panes) into project items and one session-layout proposal per space, and the guess of which agent a program or a pane label stands for.
- `types.ts`: The one interface every importer of another tool's files implements: detect() says whether the tool left files on this machine, preview() reads them (read only, nothing is ever written to the other tool's folders) and returns the items that could be brought in with secrets masked, and apply() brings in the items the person ticked.

## `src/main/services/transfer/`

Export and import of the data archive.

- `archive.ts`: Export and import of the person's own data as one archive (format in .docs/how-to/import-export.md).
- `mt.ts`: The translator of the user-facing text produced by the transfer and importer modules.
- `service.ts`: Glue of "Import and export" in Settings between the pure modules and the app: the file dialogs, the data folder, the stores of projects, pipelines, settings and extensions, and the session presets.
- `zip.ts`: A small zip writer and reader on node:zlib, so the export needs no dependency.

## `src/preload/`

The bridge between the renderer and the main process.

- `index.ts`: This preload bridge exposes the limited Electron APIs used by the renderer.
- `plugin.ts`: The preload of a plugin's hidden window (.docs/adr/0003-plugin-code-in-a-sandboxed-renderer.md).

## `src/shared/`

Types and pure helpers compiled into both processes; no Node or Electron import.

- `accessibility.ts`: This module holds the reader settings of the Agent: the switches of the accessibility panel of the Skribly sites, with the same names, values and order, taken from @skribly/ui (site/a11y): text sizes 100 to 140, the colour modes grayscale, contrast, invert and light (one at a time), and the reading options links, font, motion and focus.
- `acp-pane.ts`: Shared shapes of an ACP session shown in a pane: the start request from the registry list, one line of the pane's transcript (the person's prompt, the agent's message, a tool call, the plan or a note), and the transcript answer.
- `acp-registry.ts`: Shared shape of one agent of the ACP Registry as the ACP Registry page in Settings lists it: the name, version and description, the repository link, the registry's install instructions as read-only text, and the package install command that runs only after the person confirms it (none for a binary distribution).
- `additions.ts`: Shared model of the Extensions tab ("Rozszerzenia"): the kinds of additions a developer can bring to an agent or to a technology, their scopes, the checks every addition passes before it is stored, and the one-file bundle used by export and import.
- `agent-chats.ts`: Rules of the list of agents' own chats in the agent panel (AgentChats.tsx): which project a chat belongs to, what it is called, and which messages of its file the open chat does not show yet.
- `agent-fork.ts`: The fork path of "Extend the Agent" (.docs/adr/0005-extension-runtime-and-review.md, "Fork path"): the shapes and pure rules shared by the main process, the view and the demo.
- `agent-guard.ts`: The agent guard: which dangerous commands always ask, which groups of commands an agent may run without asking, and the rule entries these become for each agent (Claude Code, Codex, OpenCode).
- `agent-handoff.ts`: Builds structured multi-agent handoff packets and completion reports so a coordinator can delegate bounded file scopes, done criteria, and budgets to worker agents without losing context.
- `agent-hooks.ts`: The agent state hooks, shared by the main process and the renderer: which hook events Skribly adds for each agent, the pane state each event means, the payload the hook script sends to the local endpoint, and the edit of the `hooks` key of the agent's settings file.
- `agent-policy.ts`: A managed policy that caps permission modes and a few other agent settings for every project on the machine or in a team.
- `agent-todos.ts`: Reads the task list an agent keeps while it works (Claude Code's TodoWrite tool).
- `agent-work.ts`: What an agent did in a session, worked out from the lines of its own session file: the pure rules behind the Agent work view (one day, one session on a timeline, two sessions side by side).
- `app-schedule.ts`: Pure helpers for schedules that start an agent, a pipeline or a task stage at a set time, or when a new issue or pull request appears.
- `approval-attach.ts`: Builds the short message that follows an approval answer when the person attached files as evidence.
- `approval.ts`: Reads an approval question off the screen of an agent session that waits for a decision: the question, the command or file it is about, the name of a subagent when the screen names one, and the choices (yes, yes and do not ask again, no) with the keys that answer each of them.
- `attach-folder.ts`: Which files of a folder can be attached to a chat or a terminal session: the folders that are skipped (dependencies, build output, version control and caches) and the cap, so a large tree does not flood the composer.
- `attachment-preview.ts`: What the preview of an attached file shows, and the lines that name the attached files under a sent message.
- `attention.ts`: Rules of the attention inbox, shared by the main process, the renderer and the demo.
- `authors.ts`: The five authors of Skribly Agent, in the order the project shows them everywhere: the About and authors section of Settings, the authors table of README.md and AUTHORS.md (test/authors.test.ts keeps both files in step with this list).
- `automation.ts`: Automation levels of a project: for each of commit, push and merge the person picks "ask first" (the default), "do it without asking" or "never".
- `brand.ts`: The product colour of the Skribly Agent mark: the light, the dark and the high contrast value.
- `browser-find.ts`: Finding text on the page of a browser tab: which key press asks for the find bar, in the app and in the page of a tab alike, and how the reports of Chromium's own search become the "2 of 5" of the bar.
- `browser-search.ts`: What the address field of the browser view opens: an address as it is, a local host over http, a domain over https, and any other text as a search in the engine chosen in Settings.
- `browser-tabs.ts`: Pure helpers for the tabs of the browser view: a copy of a tab placed right after it, with a new id.
- `chat-activity.ts`: The quiet view and the tool log of a chat, as pure functions shared by the renderer and the tests.
- `chat-bookmarks.ts`: Bookmarks on the answers of a chat.
- `chat-export.ts`: One chat as a Markdown file: the messages of the person and the answers of the agent, under a short list of the project, the agent and the date.
- `chat-find.ts`: Finding text in the messages of an open chat: where a query matches in one text, which match to show first and which one comes next.
- `chat-fork.ts`: Pure helpers for forking a chat from a chosen message: a new session keeps the earlier turns, including that message, and the original chat is unchanged.
- `chat-fresh.ts`: A fresh agent context inside the same chat thread, as pure helpers shared by the renderer and the tests.
- `chat-goal.ts`: Pure helpers for a goal that stays on a chat until it is met, paused or cleared, so each turn can keep the same target without repeating it.
- `chat-mentions.ts`: Mentions in the chat composer: typing `@` lists the other chat sessions and `#` lists the open pull requests, and a pick becomes a chip on the draft.
- `chat-paste.ts`: Pure helpers for the chat composer: a large paste becomes a text file so the prompt stays short.
- `chat-queue.ts`: Pure helpers for the queue of a chat: moving a waiting message up or down, taking one out to send it now, and putting back one that was taken out to be edited, right after the messages that waited before it and still wait.
- `chat-quote.ts`: Pure helpers for quoting something in the next prompt: a span of an agent answer becomes a Markdown blockquote, and lines of a file or of a diff become a code block under their path and line range.
- `chat-reply.ts`: Reply to one earlier answer: the Reply action on an agent answer marks that answer for the next message, and the sent message carries the answer as a Markdown blockquote under a short lead, so in a long chat it is clear which answer the message is about.
- `chat-rewind.ts`: Pure helpers for rewinding a chat to a chosen message: the later turns are dropped, that prompt returns to the composer, and a worktree restore is allowed only when a checkpoint exists and no other chat uses the same tree.
- `chat-scroll.ts`: When a chat thread follows its end.
- `chat-secrets.ts`: Secrets of a chat message.
- `chat-shell.ts`: Shell commands from the chat composer: a message that starts with `!` is a command, not a prompt for the agent.
- `chat-stash.ts`: Pure helpers for the chat composer stash: a short list of half-written prompts and their attachments, capped so the file in the app data folder stays small.
- `chat-steer.ts`: Pure helpers for steering a follow-up into a running turn: inject when the agent process accepts it, otherwise keep the message on the existing chat queue.
- `chat-turns.ts`: Where a jump to the previous or next message of the person lands in a chat thread.
- `cli-update.ts`: How the app tells that a newer version of an agent's CLI exists, and which command updates it.
- `clip.ts`: Cuts a text to a number of UTF-16 units without leaving half of a surrogate pair at its end: `slice` can cut an emoji in two, and the lone half is not a valid character (a model API refuses it, a file shows a replacement mark).
- `closed-tabs.ts`: Pure helper for reopening a closed editor tab of the Code view: the list of closed tabs, newest last, at most MAX_CLOSED_TABS.
- `cloud-chats.ts`: The chats of Claude Code on the web that the person added to the agent panel: how a link or an id is read, the address of a chat, and the saved list.
- `command-shape.ts`: The shape of a command and of an agent's question: the only form in which they leave the computer in the work record.
- `commit-files.ts`: The files one commit changed, for the git history: the shape the interface shows and the parser of `git diff-tree --name-status -z`, where a rename or a copy carries two paths.
- `compact.ts`: When to offer compacting an agent session: the threshold of Settings → Agents in tokens of context and the check the session bar runs.
- `compare-range.ts`: The two ends of a range on the review page: the folder as it is now, a commit, or the start of an agent's turn.
- `concurrency-pools.ts`: Pure helpers for named concurrency pools: each pool caps how many pipeline steps or runs work at once and lets the rest wait in order.
- `cost-estimate.ts`: Says before the work starts how much a message or a pipeline will use.
- `cost.ts`: The cost estimate of token use: pure functions shared by the main process (tray, budgets), the renderer (board, chart, dashboard, toolbar, Settings) and the tests.
- `csv-table.ts`: Reads a CSV or TSV text into rows for the preview of an attached file.
- `deep-link.ts`: The "Open in Skribly Agent" link: `skribly://open?tracker=<host>&issue=<KEY>` (with optional `&session=<id>`), plus the legacy `skribly://task/<KEY>` and `skryba://` forms.
- `diff-notes.ts`: Notes on a diff: the type of one note, the checks that keep a stored note sane, the order the notes are read in and the single message that carries them to an agent.
- `docker.ts`: This module parses Docker command output and classifies container activity and alerts.
- `documents.ts`: The documentation a project keeps beside its code, for the Documents view: the types of the index, the front matter and title of a Markdown file, the fields of a decision record (number, title, status, date), the changelog with its unreleased part moved first, the search over the listed files, and the rule for links inside a document.
- `e2e-report.ts`: Reads the end-to-end test report that the e2e task stage writes to `drafts/e2e.md` (src/shared/task-stages.ts).
- `extension-build.ts`: Pure parts of building a plugin from a wish (.docs/adr/0005-extension-runtime-and-review.md): the agents that can build under a guard (Claude Code with the app's pre-tool hook, Codex in its workspace sandbox), the safe bounds of the time limit and the cost budget, the plugin name suggested from the wish, the brief written from the versioned template resources/extension-brief.md, and the clock of a running build: tick says whether the build goes on or stops because the time or the budget is spent; a Claude Code build also names the sandbox its approved code runs get.
- `extension-plugins.ts`: What the interface sees of a plugin of the extension API (.docs/adr/0005-extension-runtime-and-review.md): its name, the typed manifest or the problems that keep it from loading, whether the person enabled it, whether it changed since then, what was granted, whether it runs now, its last error and its last log lines (its own lines and every refusal of the broker); the review adds the git tree id of the state it shows (enabling sends it back), the change since the last enabled commit, the folder's history and the run of the plugin's own tests with the protection it ran under (the macOS sandbox profile, bubblewrap, or none and why); a page of a plugin is a view or a settings section, placed by the rectangle of its area in CSS pixels.
- `file-paths.ts`: Pure helper that joins a project folder and a path inside it with the separator the project folder uses, so a path copied from the file tree can be pasted into a terminal or the file manager.
- `file-preview.ts`: Which files of the Code view open as a preview instead of as text: images (PNG, JPEG, GIF, WebP, BMP, SVG, ICO and AVIF) and PDF files.
- `front-matter.ts`: Reads the front matter of a Markdown file (a block of `key: value` lines between two `---` lines at the top) the way skills, rules and prompts are written by hand and by other tools: with a byte order mark, with Windows or old Mac line endings, with spaces after a fence, with quoted values and with folded (`>`) or literal (`|`) blocks.
- `github-issues.ts`: Pure helpers for GitHub issues returned by the GitHub CLI: a list or a single issue with comments, used by the issues panel in the code view.
- `harness.ts`: The day of the agents on this computer, counted per calendar day: the pure rules behind the status bar.
- `hash.ts`: A short hash of a piece of text, to tell two versions of it apart: the diff of a file in the review page and the approval question that is on a pane's screen.
- `history-consent.ts`: Per-agent consent before the app reads an agent's history files, shared by the main process, the renderer and the tests.
- `history-import.ts`: Opens a past agent session from the session history as an in-app chat instead of a terminal pane.
- `history-search.ts`: Rules of the search in the message text of the session history, shared by the main process, the renderer and the demo.
- `history.ts`: Rules of the session history, shared by the main process, the renderer and the demo.
- `html-preview.ts`: Which HTML files of the Code view open as a sandboxed preview, and helpers for a preview of HTML an agent wrote in a chat answer.
- `i18n-check.ts`: Checks a language file against the source and reads and writes the files a translator exchanges.
- `i18n-plural.ts`: Plural forms of the interface, with the plural rules of each language from Intl.PluralRules.
- `i18n.ts`: Machine translation of the interface: shared, pure functions for the main process, the demo mode and the tests.
- `image-annotate.ts`: Which attached files can be marked before they go to an agent, and the name of the marked copy.
- `install-screen.ts`: Reads the screen of a hidden installer or sign-in and says what the app should show instead of a terminal: how far a download is, the address and the one-time code of a sign-in, and the question the program waits on.
- `keep-awake.ts`: Pure rule for keeping the computer awake while agents work: it is kept awake only when the setting is on and at least one session is working or starting.
- `keep-sessions.ts`: Terminals that survive a restart.
- `labels.ts`: Labels of a project: names with a colour that the person puts on a task, a TODO item or a pipeline.
- `languages.ts`: The catalogue of interface languages: code (BCP 47, as the machine translator and Intl take it), native name and Polish name.
- `large-attachment.ts`: Decides what happens to a file that is too large to attach to a chat message: when it has a local path, the path goes into the draft instead of the file being refused, however the file was added (picked, dropped or pasted).
- `limit-brake.ts`: Pure rule for the automatic limit brake: decides when background work for Claude must wait because Claude's subscription limit is running low, and names the holding window so the interface can explain why.
- `linear-text.ts`: Cuts markup out of text that does not come from us (tracker pages, attachments, Word files) in one pass.
- `markdown-preview.ts`: Which files of the Code view open as a rendered Markdown preview: a .md or .markdown file opened from the file tree (a new tab, with no line to jump to).
- `markdown-table.ts`: The Markdown tables of an agent's answer and the ways to copy one: the GFM pipe tables (a header row, a separator row of one or more dashes with optional colons, then the body rows) found outside code fences, as tab-separated text for a spreadsheet and as a plain HTML table for documents and mail.
- `math-text.ts`: Finds LaTeX formulas in a text: $$...$$ and \[...\] on a line of their own, $...$ and \(...\) inside a sentence, and a fenced block marked "math".
- `merge-request.ts`: The address of the "new merge request" page of a forge, for GitHub and GitLab alike.
- `missing-folder.ts`: Decides whether a pane starts without its working folder: a local folder that was given but no longer exists, so the pane falls back to the home folder.
- `model-change.ts`: The small row in the chat where the model or the reasoning effort was switched: it names what changed, from which value to which.
- `model-name.ts`: The readable name of a model id that an agent reports: claude-opus-5-6 is Opus 5.6, gpt-5.1-codex is GPT-5.1 Codex.
- `next-prompt.ts`: Suggests the next message of a chat session, on request: the last turns go to a one-shot, read-only agent that answers with a single message the person might send next.
- `next-waiting.ts`: Picks the next session that waits for the person, for "send and go to the next session that waits".
- `opencode-provider.ts`: An OpenAI-compatible provider for OpenCode: the checks of what the person types and the provider entry that goes into OpenCode's own configuration.
- `own-method.ts`: Looks up a method by name in a fixed table of handlers: the IPC handlers of src/main/ipc.ts and the control API methods of src/main/services/control.ts.
- `page-pick.ts`: An element or a region picked on a page of the built-in browser, and the text it puts into the next prompt.
- `palette-search.ts`: Pure matcher of the command palette: every character of the query has to appear in the text in the same order, without regard to case.
- `palette-session.ts`: Pure helper that finds the session the command palette acts on: the focused pane of the active tab of the Agents view, when that pane is a terminal or a chat that still exists.
- `pane-changes.ts`: The change preview beside a pane: the files its working folder changed, with added and removed lines.
- `pane-message.ts`: A message a person wrote to a running agent session on the issue page of Skribly Tracker, as a pane shows it: who wrote it, when, the text, and whether the agent already got it.
- `parallel-conflicts.ts`: Finds the files that two sessions change at the same time, so the person hears about it before the changes collide.
- `path-pattern.ts`: Path patterns of a project, as the Plan and Documents views use them: `TODO.md`, `.docs/plan/**\/*.md`.
- `pem-text.ts`: Finds private keys in PEM in a piece of text, as character ranges.
- `permission-mode.ts`: The four permission modes of a session: supervised (nothing is changed), accept edits, auto with the agent's own review, and full access.
- `pipeline-dag.ts`: Plans and validates multi-agent pipeline execution DAGs, grouping independent steps into parallel waves, detecting cycles or missing dependencies, and enforcing per-wave concurrency caps.
- `pipeline-layout.ts`: Pure layout logic for the pipeline canvas ("Potoki"), shared by the main process and the renderer.
- `pipeline-questions.ts`: Pure helpers for a pipeline step that asks a person a question: described choices, an optional required reason and links, a recorded answer, and a withdrawn question that no longer matters.
- `pipeline-writers.ts`: Steps of a pipeline that work at the same time and may change files in the same project folder.
- `plan-limits.ts`: Subscription limits of Claude Code and Codex for the title bar: the shapes, the parsers of what each agent records, and the small rules the renderer and the main process share.
- `plan.ts`: The plan of a project as Markdown checkboxes: the parser of one file and the summary of the Plan view.
- `plugin-api.ts`: The contract of a Skribly Agent plugin, version 1 of the extension API (.docs/adr/0002-plugin-api.md): the manifest a plugin ships as skribly-plugin.json, what it may contribute, the permissions it declares and the range of API versions it was built for.
- `plugin-compat.ts`: How a plugin survives an update of the app (.docs/adr/0005-extension-runtime-and-review.md, "Updates"): which plugin API versions this app runs, the plain reason a plugin outside them is switched off, the list of API changes a repair brief carries, and the ids of a plugin's contributions.
- `plugin-grants.ts`: What a person may grant a plugin: only what its manifest declares, or less.
- `plugin-host-protocol.ts`: The messages between the app and a plugin host (.docs/adr/0002-plugin-api.md).
- `plugin-permissions.ts`: The permission checks of the extension API (.docs/adr/0002-plugin-api.md): what a plugin asks for is compared with what it declared in its manifest, and anything not declared is refused.
- `plugin-profiles.ts`: Extension profiles: a named set of plugins for a project or a team, each kept with the wish it was built from, so the set can be picked by a workspace, moved to another machine as one file and rebuilt by a coding agent after an update of the app.
- `plugin-sdk.ts`: The SDK side of the extension API, version 1 (.docs/adr/0002-plugin-api.md): what a plugin's entry file exports and what it gets from the app.
- `pr-artifacts.ts`: Reads the answers of the GitHub Actions API about the build artifacts of a pull request: where the pull request lives, the workflow runs of its last commit and the files each run left.
- `pr-issues.ts`: Pure helper that finds the issues a pull request closes or mentions, from its title and description.
- `pr-watch.ts`: Pure helpers for watching a pull request from a session: parse a number or URL, fingerprint a snapshot, and stop on merge, close, or a quiet streak.
- `preferences.ts`: The person's choices about how the Agent looks and behaves that used to be fixed in the code: the accent colour, density and font of the interface, the sidebar, the panel layout, which agent events notify, the keyboard shortcuts, a default model per agent, date and number formats, the tray and the view shown at start.
- `prices.ts`: The dated price table behind the cost estimates: data, not code.
- `privacy.ts`: The privacy sheet: every place where the app itself talks to the network, every folder outside its own data folder that it reads or writes, and the local ports it opens.
- `private-text.ts`: Finds what should not be seen on a shared screen in a piece of text: secrets (the patterns of additions.ts), e-mail addresses, one-time codes on a line that speaks of a code, and the names of the person's accounts given by the caller.
- `production-error.ts`: Pure helpers for a grouped production error: parse the report, pick files from a stack, and suggest a commit range that may have introduced it.
- `project-actions.ts`: Reads the checked-in project actions: a `.skribly/actions.json` file in the repository that names the command which prepares a new worktree (`setup`) and the one that tidies it when a task's worktree is released (`settle`).
- `project-archive.ts`: Pure rules for archived projects, shared by the main process, the renderer and tests.
- `project-profile.ts`: The project profile of `.skribly/project.json` as the Agent reads it, in place of the old "adapt" step that had an agent rewrite the installed skills.
- `project-repos.ts`: Pure helpers for a project that spans several repositories: the main folder plus extra repos, a picker key, and grouping of changes by repository.
- `prompt-history.ts`: Recalls the prompts a person sent earlier in a chat with the up and down arrows in an empty composer.
- `prompt-suggest.ts`: Prompt suggestions for the composer of an agent: the saved prompt library, the skills read from the agent-skills CLI, and the ranking that turns what the person typed into a short list.
- `prompt-text.ts`: Cleans text that came from a project's files before it goes into an agent's terminal as a prompt.
- `pull-request.ts`: Pure helpers for GitHub pull requests as GitHub CLI returns them: a list item, a detail, a short summary of status checks, and the saved-view filters of the pull requests panel.
- `quiet.ts`: Rules of quiet notifications, shared by the main process, the settings screen and the tests.
- `quote.ts`: Quotes a text another person typed, for the Markdown files an agent reads, the same way Skribly Tracker writes them.
- `recent-searches.ts`: Pure helpers for the recent searches of the session history: the last searches, newest first, without repeats that differ only in case or spaces, at most MAX_RECENT_SEARCHES.
- `recent-sessions.ts`: Keeps the sessions in the order they were used, for Ctrl+Tab between recently used sessions.
- `recent-work.ts`: The pure rules of the "Recent work" card: which agent sessions belong to which task, which day counts as the last working day, and whether to offer the last session or a fresh one from the state file.
- `remote-view.ts`: The pages of the remote view: a phone or a browser on the same local network opens a link with a secret token and follows the chat threads and terminal panes of this computer, and sends a message to a chat thread with a plain form while control from the phone is on.
- `resources.ts`: The model of the Resources view and the parsers of the operating systems' own tools, shared by the main process, the demo and the tests.
- `retry-loop.ts`: Tells when an agent keeps running a command that keeps failing, so the app can offer to stop it before it burns the context and the limits.
- `review-guide.ts`: The review guide shown on a pull request: the first of a short list of Markdown files in the project, or a default checklist when none of those files is present.
- `review-tour.ts`: Builds the prompt for an agent-written review tour of a pull request and reads the tour back.
- `review.ts`: The review page of the code view, without the screen: the shape of one changed file with its hunks, the parser that turns the text of `git diff` into those hunks, the fingerprint of a file's diff, the reviewed marks that go with it and the order the "next unreviewed file" key walks in.
- `run-links.ts`: Pure helpers for linking a pipeline run to a subject (a task, a pull request or a session) and to tags, so the run can be found from them.
- `schedule-examples.ts`: Examples for scheduled tasks, offered while the list of schedules is empty.
- `scratch-chat.ts`: Scratch chats: a thread that is not tied to a project, run in an empty folder under the app data folder, that can be attached to a project later.
- `second-review.ts`: The review of a chat's changes by a second agent, without the screen: the question with the diff, reading the answer and the message that sends the remarks back to the author.
- `secret-text.ts`: Finds API keys and tokens in a text by the shape their services give them, and masks a value for display.
- `session-archive.ts`: Pure rules for archived sessions and for taking back a session action, shared by the main process, the renderer and tests.
- `session-folder.ts`: Pure rules for the working folder of a session: moving a chat to another folder or project, and repairing a session whose folder is gone.
- `session-handoff.ts`: Builds the prompt that hands a chat from one agent to another without starting a new thread.
- `session-left.ts`: Pure rules for reminding about an agent session that was left without a snooze, shared by the renderer and tests.
- `session-mcp.ts`: One MCP entry for every agent session the app starts (behind the experimental switch `experimental.sessionMcp`): how the Skribly MCP server (`skribly mcp`) is handed to one session, without writing any of the agent's own configuration files.
- `session-order.ts`: Pure rules for the order of agent sessions that a person sets by hand in the sidebar of the Agents view.
- `session-park.ts`: Pure rules for pinning and snoozing agent sessions, shared by the main process, the renderer and tests.
- `session-search.ts`: Searches the message text by exact phrase, words and trigrams, across the messages of every stored agent session, returning ranked sessions with matched snippets.
- `session-settle.ts`: Pure rules for settling a finished session automatically, shared by the main process, Settings and tests.
- `session-warnings.ts`: What the watch over sessions tells the interface: for each session the files another session changes at the same time and the command that keeps failing.
- `session-work.ts`: What an agent does in a session, read from the records it leaves: the shell commands it runs, the files it changes and whether each of them went through.
- `settings-experimental.ts`: The switches of Settings → Eksperymentalne: features that pass their tests but could not be tried against the real tool they depend on, so they stay hidden until the person turns them on.
- `ship-flow.ts`: Plans the one-button finish of a session: commit what changed, push the branch and open a pull or merge request.
- `short-text.ts`: An optional OpenAI-compatible endpoint for short text, such as a chat title, so a frontier agent is not spent on naming.
- `side-chat.ts`: A side chat on a session: a short parallel chat for a question that should not mix into the main history.
- `skill-colon-expand.ts`: The colon list of the chat composer: `:` and a part of a name lists the skills on this computer, and a pick puts the text of the skill into the message, where the person can cut and change it before sending.
- `skill-findings.ts`: The findings file of an agent-skills skill run, read as data: `.skribly/findings/<skill>.json`, version 1, the shape of agent-skills `schema/findings.schema.json` (written by the review and security-audit skills).
- `skill-offer.ts`: Which skills to offer to an agent session: the skills that are on for its project (enabled by hand or fitting the stack and installed, as the agent-skills CLI reports them) but not yet in the place where this agent reads skills.
- `slash-edges.ts`: Tracker accounts and sessions remove outer slashes from addresses and scopes by reading from both ends.
- `start-queue.ts`: The pure part of the background start queue: which waiting items may start now, given the limit of concurrent starts.
- `subagents.ts`: The list of subagents of one session: what each was asked to do, its kind and its state.
- `system-certs.ts`: Pure helper for the system certificate store: the bundled roots first, then the system's, each certificate once (compared without whitespace differences), so the list stays stable however often it is applied.
- `task-attachments.ts`: Pure helpers for task attachments: safe file names, limits, plain-text copies of HTML and Word files and the "Załączniki" list that goes into TASK.md.
- `task-labels.ts`: Own labels of a task: words the person puts on a task to find it again, kept in the app's data folder and never sent to a tracker.
- `task-merged.ts`: Pure helper for the stage of a task that is set from a merge: STATE.md gets "Etap: gotowe" and a next step that says why, with the rest of the file and its line endings untouched.
- `task-notes.ts`: Pure helpers for the binding notes a person writes for the agent in a task: they live in STATE.md under one fixed heading, and only the body of that section is ever read or replaced.
- `task-stages.ts`: The stages of a task that each start a fresh agent session (plan, start, implement per plan, review, end-to-end tests from the acceptance criteria, estimate, comment draft, merge request draft) and the model suggestion by task size.
- `task-tokens.ts`: The per-task token view: the agent sessions that belong to one task, each with its tokens by model, the effort the app started it with, and the size of its current conversation, plus the advice to start fresh from the state file.
- `terminal-search.ts`: Finds text in the lines of a terminal's scrollback, for the search in a terminal pane.
- `terminal-tape.ts`: The recent output of a terminal together with the sizes it was printed at, and the replay of it into a new view.
- `themes.ts`: This module defines built-in themes and converts theme colors into renderer and terminal variables.
- `ticket-diff.ts`: Pure comparison of a tracker ticket with what was seen before, shared by the main process, the renderer and the tests.
- `ticket-slim.ts`: Slims the text of a tracker ticket before it is saved for an agent: quoted e-mail history, signatures and quotes that repeat what the ticket already says are cut, and a marker such as "[… cut: quoted history]" stays where text was cut, so a reader sees that something was removed.
- `token-ranges.ts`: Finds web tokens (JWT) and a name with a password in an address, as character ranges, reading each sign of the text a fixed number of times.
- `tracker-sync-bridge.ts`: Bridges Skribly Agent sessions with Skribly Tracker tabs (Agents, Approvals, Inbox, Work Graph) via structured sync payloads and approval escalations.
- `transfer.ts`: Types and pure helpers of "Import and export" in Settings.
- `types.ts`: The contract between the main process and the interface.
- `ui-language.ts`: Display language choice shared by the main process and the renderer.
- `update-feed.ts`: Where Skribly Agent reads its updates: the GitHub Releases of its own public repository skribly/agent, with no token.
- `usage-limit.ts`: Reads from the bottom of an agent's screen that it stopped on a usage limit, and when the limit resets.
- `usage.ts`: Pure helpers for the token chart, shared by the main process (which cuts local days) and the renderer (which turns a usage report into chart series).
- `vcs.ts`: Git accounts (GitHub, GitLab, Bitbucket, Gitea or Forgejo, Azure DevOps) and activity in repositories.
- `verification-gate.ts`: Evaluates verification gate checks (typecheck, lint, tests, headers) run at the end of an agent task and decides whether the task can finish or must retry.
- `view-history.ts`: Back and forward between the views of the main window.
- `visual-diff.ts`: The comparison behind the visual regression check (local task "Visual regression after a deploy"): two screenshots as raw bitmaps of four bytes per pixel (the order of the colour channels does not matter as long as both use the same, as Electron's `toBitmap` does), compared pixel by pixel on the colour channels with a tolerance per channel, so antialiasing and compression noise do not count.
- `visual-pages.ts`: The key pages and widths of a project's visual regression check, as kept in the project settings (ProjectConfig.visualPages and visualWidths).
- `waiting-tasks.ts`: The tasks that wait for the person, for the "Waiting for you" list next to the agent sessions.
- `win-cmd.ts`: Runs a Windows batch file (`.cmd` or `.bat`, such as the npm shims of `claude`, `codex` or `code`) without handing the arguments to cmd.exe as they are.
- `work-record.ts`: The work record an agent session sends to Skribly Tracker (core ADR 0072): pure functions, tested without the app.
- `worktree-board.ts`: The model of the Worktrees view, shared by the main process, the interface and the demo: one row per git worktree of every project in the app, the rules that decide whether a row may be removed, the filters of the view, the pure helper that merges open chat sessions onto the rows and the parser of `git status --porcelain=v2 --branch -z` that gives the state of one tree in a single call.
- `worktree-cleanup.ts`: Plans safe cleanup of agent git worktrees, identifying merged or idle worktrees eligible for removal while protecting dirty or active sessions.
- `worktree-pool.ts`: The pure rules of busy-folder detection and the pool of prepared worktrees.
- `wsl.ts`: Windows Subsystem for Linux: running a pane's shell and agent inside a WSL distribution instead of in Windows.

## `src/renderer/src/views/`

One file per screen of the activity bar.

- `Agents.tsx`: This component displays agent sessions, workspaces, and their controls.
- `Audits.tsx`: This component presents project audit findings for security, accessibility, and search quality.
- `Browser.tsx`: This component provides an embedded browser with navigation, device views, and page tools.
- `Code.tsx`: This component provides project file browsing, search, editing, and code actions.
- `Docker.tsx`: This component displays Docker containers, images, volumes, contexts, and alerts.
- `Documents.tsx`: The Documents view: the documentation the open project keeps beside its code.
- `Extend.tsx`: The "Extend the Agent" view (.docs/adr/0005-extension-runtime-and-review.md): the plugins found in the extensions folder of the data folder and the review page of each.
- `Help.tsx`: This component presents application guidance, shortcuts, workflows, and support links.
- `Home.tsx`: This component displays the project dashboard with recent activity and common actions.
- `Pipelines.tsx`: This component renders visual pipelines, their steps, and pipeline execution controls.
- `Plan.tsx`: The Plan view: the Markdown checkboxes of the open project's plan files (TODO.md, .docs/TODO.md, a folder of step files; the list of path patterns is kept in the project's settings and edited here).
- `Plugins.tsx`: This component lists installed and available plugins and their management actions.
- `Resources.tsx`: The Resources view: for every pane of the app, the memory and processor share of its whole process tree (the agent, its shells, test runners, dev servers, browsers) and the ports those processes listen on, next to the machine's free memory and swap, with a warning in words when free memory is short.
- `Settings.tsx`: This component provides controls for application, agent, tracker, accessibility, and project settings.
- `Skills.tsx`: This component lists agent skills, their repository state, and installation actions.
- `TaskManage.tsx`: This component displays a task and manages its comments, assignment, timing, and agent actions.
- `Tasks.tsx`: This component lists project tasks and provides filtering, searching, and task creation controls.
- `Themes.tsx`: This component displays built-in and imported themes with preview and selection controls.
- `Work.tsx`: The Agent work view: what the agents did on one day, in one place, read from their own session files.
- `Worktrees.tsx`: The Worktrees view: every git worktree of every project in the app in one list, with its branch, last commit and its age, the distance to its upstream and to the project's main branch, whether it is clean and merged, and the pane of the app that works in its folder.

## `src/renderer/src/components/`

Shared React components.

- `AboutSettings.tsx`: Settings → "O aplikacji i autorzy": the version and the update channel (stable or beta, from the settings, read from the GitHub Releases of skribly/agent) with the same check for updates as the Updates section, the five authors of src/shared/authors.ts with their bundled photos and links (cards that swipe one at a time in a narrow window), the links to the repository, issues, changelog and documentation, the MIT licence text read from the LICENSE file at build time and, in a section that opens on demand, THIRD_PARTY_NOTICES.md (written by scripts/notices.mjs), loaded as its own chunk only when the section is opened.
- `AccessibilitySettings.tsx`: This component renders the reader settings of the application interface.
- `AcpPane.tsx`: The body and the composer of an ACP session pane in the Agents layout (W3-A-T15): the transcript of the person's prompts, the agent's messages, its tool calls with their status and notes, the agent's current plan beside them, and a composer that sends the next prompt through acpPrompt (a prompt sent while the agent works waits in the main process until the turn ends).
- `AcpRegistrySettings.tsx`: Settings → ACP Registry: lists the agents of the official Agent Client Protocol registry (fetched through the main process only when this page opens, honouring the "no network calls" switch) with their name, version, description, repository link and the registry's install instructions as read-only text.
- `ActivityCard.tsx`: This component displays repository activity as recent charts and contribution heatmaps.
- `AdditionsPanel.tsx`: Tab "Rozszerzenia" of the Plugins and MCP view: the developer's own prompts, rules, skills, MCP servers and shell commands, per agent or per technology.
- `AgentChat.tsx`: This component renders agent chat messages and the message composer.
- `AgentChats.tsx`: The list of the agents' own chats in the agent panel: the projects and chats that Claude Code, Codex and Copilot CLI keep on this computer, and the chats of Claude Code on the web that the person added (CloudChats.tsx).
- `AgentDock.tsx`: This component provides the docked agent conversation panel.
- `AgentGuardSettings.tsx`: This component renders the agent guard section in Settings: the main switch (off by default), per agent the groups of commands it may run without asking, the read-only list of commands that always ask, a preview of the exact files and entries that will change, and the removal of everything Skribly added.
- `AgentHandoff.tsx`: The dialog that hands a plan item or a document to an agent as a task, the same way the Code view sends code: the prompt is shown first and the person edits it, then it goes to a running session of the project (typed into its terminal) or starts a new session of an installed agent in the Agents layout.
- `AgentHooksSettings.tsx`: The Settings card of agent state from hooks in the "Sesje i sterowanie" section.
- `AgentOverview.tsx`: This component shows a keyboard navigable overview of active agent sessions.
- `AgentToolbar.tsx`: This module contains controls shared by agent chats and terminal sessions.
- `AgentsSettings.tsx`: Settings → Agenci: default agent, automatic CLI updates, detected agent cards, custom CLI agents, default and stage-based models, prompt suggestions, short-text model, chat title instruction, and queue, compacting, keep-awake and concurrency pool limits, grouped into tabs with lifted form drafts so switching tabs keeps half-filled inputs.
- `AppSidebar.tsx`: The sidebar of the window, built on the kit's SidebarRail: a compact rail with one button per section, the section's panel opening to the side over the content (the pin docks it), and below 900 px a drawer whose levels slide in as screens.
- `AppearanceSettings.tsx`: This component renders appearance and onboarding preferences.
- `ApprovalBar.tsx`: The bar under a pane whose agent waits for a decision: the question, the subagent name when the screen names one, the command or file it is about, and a button for each choice the screen offers (yes, yes and do not ask again, no), labelled with the agent's own words.
- `AttachmentPreview.tsx`: The preview of an attached file, opened from its chip in a draft (AgentToolbar.tsx) or under a sent message: an image, a sound with the system's playback controls, a rendered Markdown file, a CSV or TSV table, highlighted JSON or code, the list of files in a ZIP archive, and a button that opens a PDF in the system's reader.
- `AttentionInbox.tsx`: The attention inbox of the Agents view and the live region that announces its count.
- `BrowserDevTools.tsx`: The developer tools of one browser tab, docked beside or below its page, with a divider to drag or move with the arrow keys.
- `BrowserFind.tsx`: The find bar of a tab in the built-in browser.
- `BrowserPick.tsx`: The picking mode of a tab in the built-in browser: a clear layer over the page takes the pointer and the keys, so nothing on the page is clicked, and draws a frame around the element under the pointer.
- `CardGrid.tsx`: This component lays out a collection of cards as a grid, or as the kit's swipe row in a narrow window.
- `ChatBookmarks.tsx`: The list of bookmarked answers in the header of a chat.
- `ChatExport.tsx`: The button that saves a chat as a Markdown file, in the header of a chat and beside a chat read in the archive.
- `ChatFind.tsx`: The find bar of an open chat.
- `ChatProjectMenu.tsx`: The menu in the header of a chat that moves it to another project of the app.
- `ChatSecrets.tsx`: Secrets of the chat composer: a key found in a text that enters it (store/composer-door.ts) becomes a chip and leaves its reference in the text, and the composer's menu adds a secret by hand or attaches a stored one.
- `CloneRepo.tsx`: This component provides a dialog for cloning a repository from a link.
- `CloudChats.tsx`: The remote part of the agent panel's chat list: chats of Claude Code on the web.
- `CodeEditor.tsx`: This module wraps Monaco's editor and diff editor for project code and comparisons.
- `ComposerMenu.tsx`: The one menu of the chat composer for everything that is not needed for every message: each action has its name, the groups say what it works on, and a switch decides if a message steers a running turn.
- `Confirm.tsx`: A question before something is removed: a title, one sentence and a button that stays busy until the action ends.
- `ControlSettings.tsx`: Settings → Sesje i sterowanie: session restore, tmux keep-alive, auto-settle, reminders, worktree directory, agent hooks, SSH machines, remote view, local control API, the skribly CLI, the skribly skill and MCP snippets, grouped into tabs with lifted form drafts so switching tabs preserves half-filled inputs.
- `Cost.tsx`: The estimated cost next to a token count, in a muted tone with tabular figures, and its breakdown.
- `CostNotice.tsx`: What a message or a pipeline will use, said before it starts.
- `CostSettings.tsx`: Settings → Koszt: every option of the cost estimate, each with a one-line explanation.
- `CursorPanel.tsx`: This component manages Cursor detection, project rules, and integration actions.
- `CutTextHint.tsx`: Shows the whole text of a label that the layout cuts with an ellipsis, such as the path of a project or the command of a custom agent.
- `DockerSettings.tsx`: This component renders Docker monitoring preferences and daemon connection settings.
- `DockerStatus.tsx`: This component displays Docker health in the application status bar.
- `ExtensionBuild.tsx`: Building a plugin from a wish in the "Extend the Agent" view (.docs/adr/0005-extension-runtime-and-review.md): the wish form (the wish in the person's words, a name suggested from it, a picker of the installed coding agents, where only the agents with a build guard can be chosen, and the time limit and the budget within their safe bounds; a plugin cannot install packages, so there is no switch for it) and the build pane: the agent's terminal with, beside it, the time left, the cost against the budget (or why only the time limit applies), the steps committed so far, the protection the plugin's code gets when the person lets the agent run it (SandboxNote: the macOS sandbox profile, bubblewrap, or no sandbox on this system and why, always offline; the review page shows the same note before and after its test run) and the stop button.
- `ExtensionFork.tsx`: The fork path in the "Extend the Agent" view (.docs/adr/0005-extension-runtime-and-review.md, "Fork path"): for a change deeper than a plugin, a git worktree of the Agent's own source on the branch `fork/<name>`, built with the source's own scripts and started as a separate development build with its own data folder, beside the installed app and never in its place.
- `ExtensionProfiles.tsx`: Extension profiles in the "Extend the Agent" view (.docs/adr/0005-extension-runtime-and-review.md, "Profiles"): a named set of plugins for a project (kept on this computer) or a team (kept in the repository), each plugin with the wish it was built from.
- `FolderRepair.tsx`: The offer shown on a session whose working folder is gone: choose another folder, continue without the project, or check again once the folder is back.
- `Formula.tsx`: One LaTeX formula, drawn by KaTeX (lib/math.ts), and the text of an agent's answer with its formulas drawn.
- `GeneralSettings.tsx`: Settings → Edytor i powiadomienia: editor, language, tray, search engine, links to appearance and the tour, notifications and mutes, and date, time and number formats, grouped into tabs.
- `GitGraph.tsx`: This component lays out Git commits into lanes and renders their history graph.
- `GoalBar.tsx`: The goal of a chat above the message field: its text on one line and a menu to pause, resume, finish, change or clear it.
- `GuestShare.tsx`: Sharing one chat thread with a guest on the local network, from the chat composer toolbar.
- `HandOverNotice.tsx`: The dialog of store/hand-over.ts: a text on its way to an agent holds a key.
- `HarnessStatusBar.tsx`: The work of the agents in the status bar: how many work and wait now, what today costs, and a panel with the day.
- `HerdrPanel.tsx`: Tab of the Agents view that lists the workspaces and agents of Herdr with their states.
- `HistoryMessages.tsx`: The search in the message text of the session history window (SessionHistory.tsx).
- `HtmlPreview.tsx`: A sandboxed preview of HTML an agent wrote in a chat answer.
- `ImageAnnotate.tsx`: A canvas editor for marking an image with a pen, arrows and boxes before it is sent to an agent.
- `Install.tsx`: This module manages agent and tool installation jobs from the renderer.
- `InstallStep.tsx`: What the install window shows instead of a terminal: the steps of the way (what is needed first, the agent, its sign-in), a progress bar with a percentage when the installer prints one, the address and the one-time code of a sign-in with buttons to open and copy them, and the question an installer asks as buttons or a field.
- `Labels.tsx`: The labels of the open project in the look of the kit: a badge per label (a kit tone, or a custom colour that passed the 3:1 check, filled with it and with black or white text, whichever contrasts more), a menu that puts labels on one item (opened from a button or from the context menu of a task, a TODO item or a pipeline), the manager where a label is created, renamed, recoloured and deleted, and the filter and group bar of a list.
- `LanguageSettings.tsx`: Settings, "Language and translation": the interface language select and "Translate the Agent", where a user adds or fixes a language without a build.
- `LayoutSettings.tsx`: Settings → Układ i skróty: the view shown at start, the sidebar (pinned at start, labels, panel width), the panels of a tab (how many, where a new one stands), the agent panel (open at start, width) and the keyboard shortcuts.
- `LeftSessions.tsx`: The reminder about agent sessions that were left without a snooze: a part of the attention inbox and one message.
- `LimitHoldBar.tsx`: Compact status line and override button shown wherever an automatic Claude job waits for the subscription limit brake (the start queue, schedules and pipeline runs).
- `Logo.tsx`: The Skribly Agent mark, drawn by the Logo of @skribly/ui (kind `agent`), the same mark as ui.skribly.pl.
- `McpHealth.tsx`: The two dialogs behind the buttons of an MCP server row: the health check and the copy of one entry to another agent.
- `MermaidBlock.tsx`: One Mermaid diagram of a document or a Markdown preview: the drawing as an image, with its source one click below for a screen reader and for copying.
- `NameInput.tsx`: The field that takes the place of a name while it is being changed: the name of a card, of a session in the sidebar and of a panel in the Agents view.
- `Onboarding.tsx`: This component presents the first steps for setting up a project in Skribly.
- `OpencodeProvider.tsx`: The OpenCode provider section in Settings: set up an OpenAI-compatible provider (name, API address, the name of the environment variable that holds the key, the models) so OpenCode can use other models.
- `Palette.tsx`: This component provides the command palette for navigating and performing actions.
- `PaneChanges.tsx`: The change preview beside an agent pane: the files that the pane's working folder changed, with added and removed lines, opened from the pane header.
- `PaneMessages.tsx`: The strip under a pane with the messages people wrote to its session on the issue page of Skribly Tracker: who wrote each one, when, and the text, as plain text that is never translated and never drawn as Markdown.
- `ParallelWriters.tsx`: The note about steps of a pipeline that would change files at the same time in one folder: which steps, in which stage, and a button that puts them one after another.
- `PermissionModePicker.tsx`: The permission mode of a session: supervised, accept edits, auto (with the agent's own review) or full access.
- `PlanLimits.tsx`: Subscription limits in the title bar, and the recorder setting in Settings → Cost.
- `PolicySettings.tsx`: The managed policy section in Settings: the effective caps for the open project, the files they come from, and a form that writes only the machine file in the app data directory.
- `PrefRow.tsx`: One row of Settings for a choice of src/shared/preferences.ts: the title and hint, the control and a reset button that writes the default back (disabled while the default is in place).
- `PrivacySettings.tsx`: This component renders the privacy sheet in Settings: the switch "no network calls by the app", the per-agent answers for reading history files, and the lists of network calls, folders and local ports.
- `ProductionErrorPanel.tsx`: A panel that takes a grouped production error, shows the suspected commit range, starts an agent to propose a fix, and can open a draft pull request.
- `ProjectArchive.tsx`: The archived projects in Settings → Projects: a list under the active ones with a button that brings a project back and one that takes it off the list for good.
- `ProjectProfile.tsx`: The project profile dialog of the Skills view: what `agent-skills init` wrote to `.skribly/project.json` (stack, commands, conventions) and the workflow file, as the Agent reads them and adds them to every task's TASK.md.
- `ProjectSkills.tsx`: The skills of the open workspace, as the agent-skills CLI sees them.
- `ProjectsSettings.tsx`: Settings → Projekty: the list of active and archived projects and the tabbed ProjectEditor for one project.
- `PromptSuggest.tsx`: Prompt suggestions while the person types to an agent, and the library of saved prompts.
- `QueueEdit.tsx`: Editing a message that waits in the queue of a chat.
- `RecentWork.tsx`: The Recent work card on Home: the tasks agents worked on during the last working day that had sessions (weekends are skipped), each with a choice between the last session and a fresh one from the state file, and between a terminal and a chat.
- `RemoteViewSettings.tsx`: The Settings card of the remote view in the "Sesje i sterowanie" section.
- `RemoveProject.tsx`: Taking a project off the list, from every place that lists projects: the project picker, the dashboard, the Agents sidebar and Settings.
- `SecondReviewDialog.tsx`: The review of a chat's changes by a second agent: the person picks the reviewer (another agent than the author is offered first and the choice is remembered), sees at most five remarks with the way each one fails, can leave some out, and one button sends the rest back to the author as a message.
- `SessionArchive.tsx`: The archive of agent sessions, shown in the Agents view in place of the panes, and the button that opens it.
- `SessionGroups.tsx`: Named groups of agent sessions in the sidebar of the Agents view, above the projects.
- `SessionHistory.tsx`: The session history: one list of the past sessions of the agents whose own files the app reads, for the open project or for all projects, with search by text and a filter by agent.
- `SessionLabels.tsx`: Labels of agent sessions in the sidebar of the Agents view.
- `SessionNote.tsx`: The note on an agent session in the sidebar of the Agents view: why something was done or what the session waits for.
- `SessionOrder.tsx`: The order of the sessions in the sidebar of the Agents view, set by hand (rules in src/shared/session-order.ts).
- `SessionParkAlarms.tsx`: When a timed snooze ends, refresh the attention inbox so the session is listed again without a click.
- `SessionParkControls.tsx`: Pin and snooze controls for one agent session, used on the session list and the overview cards.
- `SessionStarts.tsx`: The sessions that start behind the New session dialog (store/session-starts.ts): which wait, which start, which work and which did not start and why.
- `SessionWarnings.tsx`: The warnings about an agent session: another session changes the same files at the same time, or the agent keeps running a command that keeps failing.
- `SessionWindow.tsx`: One agent session in a window of its own: its terminal or ACP conversation, the approval bar and the toolbar, with the files its folder changed beside it.
- `SettingsTabs.tsx`: Shared tab strip for long Settings sections: wraps @skribly/ui's Tabs and TabPanel, remembers each section's last selected tab in localStorage, responds to external section/tab events and mounts only the active panel's content.
- `SeveralModels.tsx`: The models of the agents that get one message together, in the New session dialog.
- `ShipSession.tsx`: Finishes a session in one confirmed step: commit what changed, push the branch and open a pull or merge request.
- `SideResizer.tsx`: The handle that changes the width of the list on the left of a view: Agents, Tasks, Documents and Code.
- `SideResult.tsx`: The way back from a side chat (src/shared/side-chat.ts): a button on a finished answer puts it as a quote into the message field of the main chat and shows that chat, in the agent panel or in its pane, with the caret after the quote.
- `SkillsOffer.tsx`: The skills offer of a live agent session: when the project has skills switched on that this agent does not have yet in the folder where it reads skills, the session bar shows a button with their number.
- `StageModelSettings.tsx`: Settings → Agents cards for task-size models and agent limits.
- `StartQueue.tsx`: The start queue strip: shows the jobs waiting or starting in the background queue (batch estimates, resumed work), with the number of concurrent starts allowed, and clears the finished ones.
- `StateChip.tsx`: The state of an agent session as a coloured dot with its name, and the names of all states.
- `StopAgents.tsx`: The question before every agent is stopped at once, opened from the panel of today's work in the status bar and from the command palette.
- `TaskDrafts.tsx`: The drafts of a task: the estimate, the comment, the merge request text and the end-to-end test report that the stage buttons write into the task folder.
- `TaskFiles.tsx`: The attachments list in the task details: files fetched from the tracker into the task folder and files the person added with "Dodaj plik".
- `TaskLifecycle.tsx`: Archive, restore, reset and purge buttons of a task that has a folder in the project.
- `TaskNotes.tsx`: The notes box in the task details: what the task is about, which files, what not to touch.
- `TaskOwnFields.tsx`: The person's own additions to a task in its details: for a task made in Skribly, a button that edits its title and description after the folder exists (labels live in Labels.tsx).
- `TaskStages.tsx`: The stage buttons of a task: plan, start, implement per plan, review, estimate, comment draft and merge request draft.
- `TaskTokens.tsx`: The tokens of a task: its agent sessions with tokens by model, the effort the app started them with and the size of the current conversation, and the advice to start fresh from the state file when the context is large after a long break or the conversation is very long.
- `TerminalBar.tsx`: This component renders controls for a live agent terminal session.
- `TerminalView.tsx`: This component connects an xterm terminal to a session in the main process.
- `TitleActions.tsx`: Provides title bar actions for theme selection and help.
- `Toasts.tsx`: Renders transient success, error, and information notifications.
- `TokenChart.tsx`: The token chart of the home screen.
- `Tour.tsx`: Defines and renders the guided tour through the application interface.
- `TrackerChanged.tsx`: The "changed in tracker" badge for task lists and the box that says what changed: the new comments of others, a changed description and a changed status.
- `TransferSettings.tsx`: Settings → "Import i eksport": export of the person's own data as one archive, import of such an archive with a shown plan (tick what to take, keep mine or take theirs for what differs), and import from other tools (Herdr and the agents' own files) always through a preview first.
- `UsageBoard.tsx`: The usage board: token use per day, agent and project for a chosen period, opened from the token chart.
- `VcsSettings.tsx`: Provides account, repository, folder, and author identity settings for Git services.
- `VisualRegression.tsx`: The visual regression tab of the Audits view.
- `WindowCaptureDialog.tsx`: Shows the windows open on the desktop so the person can attach a snapshot of one to the draft.
- `WorktreeConflicts.tsx`: The pairs of worktrees that will conflict when they are merged, above the list of the Worktrees view: the two branches, the files both changed in the same place, and a button to the session of either tree, so the agents can be told before anybody merges.
- `WorktreePool.tsx`: The interface of busy-folder detection and the pool of prepared worktrees: the "main folder is busy" notice in the start dialog with "Pracuj równolegle", the first-worktree questions (setup command, local files to copy, "Nie czekaj"), the project settings for them, and the "Usuń wolne worktree" button.
- `settings-rows.tsx`: Shared row, header, snippet, mute list and small form helpers used across the Settings view and its section modules.
- `ui.tsx`: Contains shared renderer controls such as modals, empty states, badges, and toggles.

## `src/renderer/src/components/code/`

Components of the Code and changes view.

- `AgentSend.tsx`: Builds the dialog for sending selected code or files to an agent session.
- `BottomPanel.tsx`: Manages the project shell shown in the expandable bottom terminal panel.
- `ChangesPanel.tsx`: Displays Git changes and actions for staging, committing, branching, and synchronizing.
- `CommitFiles.tsx`: The files of the commit chosen in the git history.
- `Confirm.tsx`: Renders a focused confirmation dialog for an action that needs explicit approval.
- `DiffReview.tsx`: The diff of one file with the review notes beside it: write a note on a line or a range of lines, see every note of the review in one list, edit, remove or jump to one, and send them all to an agent.
- `EditorArea.tsx`: Coordinates editor tabs, file loading, diffs, history, and agent actions.
- `FileTree.tsx`: Renders a recursive tree of project files and directories.
- `IssuesPanel.tsx`: Browse, open and comment on the project's GitHub issues in the code view, and link one to a chat session of the same project.
- `MonacoEditor.tsx`: Hosts the shared Monaco editor and preserves view state between file tabs.
- `PrArtifacts.tsx`: The build artifacts of a pull request, shown beside its changes: a button reads the list through the GitHub CLI, and each row has the file name, the workflow, the size and the day it expires.
- `PullRequest.tsx`: Shows pull request or merge request status and creation controls for a project branch.
- `PullRequestsPanel.tsx`: The pull requests side panel of the Code view: the open pull requests of the project, recently merged ones, saved filter views, stacked pull requests, a review guide, an agent-written review tour on request and the detail of one (title, body, branches, checks and files).
- `QuickOpen.tsx`: Provides fuzzy file opening with recent files and optional line and column targets.
- `ReviewPage.tsx`: The review page of the code view: every changed file of the project on one scrollable page, in one of four scopes (the uncommitted changes; everything going into the merge request: the changes since the merge base with the base branch plus the uncommitted ones; the last turn: what changed in the folder since an agent last started working; or between two points the person chose: commits, starts of turns and the folder now, ReviewRange.tsx).
- `ReviewRange.tsx`: The choice of the two ends of a range on the review page: the folder now, the start of a kept turn of an agent, or a commit of the project, newest first, with a button that swaps them.
- `ReviewSend.tsx`: The dialog that sends the notes of a review to an agent session as one message, or copies the message.
- `SearchPanel.tsx`: Searches project files and groups matching lines into a virtualized result list.
- `VirtualList.tsx`: Renders only the visible rows of a fixed-height list with overscan.
- `fuzzy.ts`: Provides file tree flattening, query parsing, fuzzy scoring, and file ranking.
- `models.ts`: Maintains Monaco models, saved versions, editor access, and incremental file replacement.
- `notes.ts`: The notes of the review that is open in the code view, for the active project.
- `prompt.ts`: Defines code actions and builds bounded prompts for agents.
- `quote.ts`: Quotes the selected lines of an editor or a diff in the chat of the project, in the agent panel on the right.
- `store.ts`: Defines and persists the state of code tabs, searches, panels, and editor requests.

## `src/renderer/src/store/`

Zustand stores of the renderer.

- `agent-chats.ts`: Opens a session from an agent's own files as a chat of the agent panel, for the panel's list (AgentChats.tsx) and the session history window (SessionHistory.tsx).
- `app.ts`: This module stores application-wide state such as projects, settings, agents, themes, and updates.
- `archive.ts`: Archiving and restoring agent sessions, and the Undo of a session action, for every place in the interface that offers them.
- `chats.ts`: This module stores chat sessions, messages, and their active conversation state.
- `composer-door.ts`: The one door for text that enters a chat composer without being typed: a paste, a quote, a prompt put back by a rewind, a saved prompt, a suggestion or a restored draft.
- `composer-files.ts`: Files that another view left for the composer of a session: files dropped on its row in the sidebar of the Agents view.
- `hand-over.ts`: The check before a text goes to an agent without passing a chat composer: code and review notes sent from the Code view, a plan item or a document, audit findings, a guest's proposal, a tracker message, the first prompt of a new session, the broadcast field and the message field of an ACP pane.
- `layout.ts`: This module stores the renderer layout state, including panels, docking, and view dimensions.
- `project-archive.ts`: Archiving a project and bringing it back, for the places in the interface that offer it.
- `session-folder.ts`: Changing where a session works: moving a chat to another project and the repair of a session whose folder is gone, for every place in the interface that offers them.
- `session-starts.ts`: Starts sessions for the New session dialog.
- `session-warnings.ts`: The warnings of the watch over sessions (src/main/services/session-watch.ts) in a window: the current list, how to put one away and how to stop the agent it is about.

## `src/renderer/src/lib/`

Renderer helpers, the IPC proxy and the demo API.

- `accessibility.ts`: Applies accessibility settings, page scaling, guest zoom, and reduced-motion behavior.
- `api.ts`: Provides the typed renderer API over the Electron preload bridge or demo mock.
- `appearance.ts`: The look every window of the app shares: the theme, the accessibility settings, the number and date formats and the hiding of private data from Settings, kept up to date when the settings or the system change.
- `chat-scroll.ts`: Keeps a chat thread at its end while messages arrive, by the rules of @shared/chat-scroll.
- `chat-turns.ts`: Alt+PageUp and Alt+PageDown move a chat thread to the previous or next message of the person.
- `cost.ts`: The cost settings of the interface in one hook: the price table in force (the shipped one with the user's overrides, rebuilt only when they change), the rate of the chosen currency, whether cost is on for a place, and the functions that price a usage row and format an amount in the interface language.
- `deep-link-open.ts`: Opens what an "Open in Skribly Agent" link names: the Tasks view of the project that holds the task, with a short notice, or the Tasks view with a notice that the task is not in any project yet.
- `doc-render.tsx`: Renders a project's Markdown document for the Documents view as React elements, read only.
- `first-agent.ts`: Decides which agents the First steps card offers to install or to sign in to.
- `fit.ts`: Keeps the app's own floating boxes inside the window: the overlays that do not come from the kit (whose React Aria popovers flip and shift on their own), such as the label menu opened at the pointer, the session peek beside the sidebar and the menus that open above a composer.
- `format.ts`: Formats relative dates, token counts, plurals, and short dates for the active language.
- `help-centre.ts`: The address of the Skribly Agent topic in the help centre, help.skribly.pl.
- `legacy-storage.ts`: Interface settings in localStorage that were saved before the product was renamed (keys that start with "skryba.").
- `limit-brake-text.ts`: Formats the one-line explanation for an automatic job held by Claude's subscription limit brake.
- `mark-seen.ts`: Marks a finished or unseen session as looked at while its pane is on screen and the window has the focus, unless the person marked it as unseen and has not opened it anew (unread.ts).
- `markdown.ts`: Converts Markdown text into sanitized HTML with common Markdown extensions and LaTeX formulas (math.ts).
- `mask.ts`: Hides secrets, account details and pairing codes in the window while the person shares or records the screen (setting maskPrivate).
- `math.ts`: LaTeX formulas in rendered Markdown and in the answers of agents.
- `mermaid-draw.ts`: Turns the text of a Mermaid diagram into an SVG, and the SVG into the address of an image.
- `mermaid.ts`: Draws the Mermaid diagrams of rendered Markdown.
- `mermaid.worker.ts`: The worker that draws Mermaid diagrams, one at a time, away from the window's own thread (mermaid.ts starts it and stops it when a diagram takes too long).
- `mock-cast.ts`: The shared demo cast of Skribly as the demo mode uses it: the people, projects and labels of demo-cast.json, the Agent's copy of core's cast (scripts/demo-cast.mjs writes it, test/demo-cast.test.ts compares it with core).
- `mock-docs.ts`: Demo data of the Documents view: the demo project's README (the one the Code view shows), a changelog with its unreleased part below a release, a small `.docs/` folder with a how-to page, a reference page with a diagram and three decision records.
- `mock-drafts.ts`: Demo data of the task drafts and the background start queue: WEB-142 comes with an estimate and a merge request draft, saved drafts are kept in memory, and queued starts finish after a short pause, as the app's queue would.
- `mock-fork.ts`: Demo data of the fork path: a cloned source of the Agent in the demo data folder and one change, built and with two commits over develop, so every button of the card shows.
- `mock-guard.ts`: Demo data of the agent guard section in Settings: Claude Code is guarded with the groups read, edit and git, Codex and OpenCode are not, and a preview shows the entries that the real shared module would write for the chosen groups.
- `mock-limits.ts`: Demo data of the subscription limits: Claude Code with the recorder installed (5-hour window at 42%, weekly at 81%, so the warning tone shows) and Codex on a plus plan.
- `mock-plan.ts`: Demo data of the Plan view: a TODO.md and a folder of step files for each demo project, read through the demo's own file calls so the Code view opens the same text and an edit made there shows up in the plan.
- `mock-pool.ts`: Demo data of busy-folder detection and the worktree pool: the main folder of the demo project is held by WEB-142, so starting another task offers "Pracuj równolegle", and the pool has one free worktree that "Usuń wolne worktree" removes.
- `mock-profiles.ts`: Demo data of the extension profiles: a profile of the open project that names the demo plugin and one plugin that is not there yet (so the rebuild plan shows), and a team profile kept in the repository.
- `mock-recent.ts`: Demo data of the Recent work card: three tasks worked on during the last working day (a Monday shows Friday), one of them with a large old session so that "fresh" is preselected.
- `mock-resources.ts`: Demo data of the Resources view: every demo pane gets a believable process tree (the shell, the agent, a dev server, a test runner, a headless browser) whose processor share moves a little on every read, so the refresh is visible.
- `mock-review.ts`: The review page in demo mode: turns the changed files of a demo project into hunks with a small line diff and keeps the reviewed marks in memory, through the same shared helpers the main process uses, so the browser demo behaves like the app.
- `mock-tokens.ts`: Demo data of the tokens of a task: WEB-142 has two sessions (one large that ended a day ago, so the advice to start fresh shows), WEB-151 one small session, any other task none.
- `mock-tracker-watch.ts`: Demo data of the tracker watcher: WEB-142 is marked "changed in tracker" with a new comment from a colleague and a changed description, and opening the task in the demo clears the mark, as the app does.
- `mock-vcs.ts`: Supplies deterministic demo data and behavior for Git service accounts and activity.
- `mock-work.ts`: Demo data of the Agent work view: the demo sessions of the history and the demo panes that run now, each with a made-up course (messages, changed files, permissions, commits).
- `mock-worktrees.ts`: Demo data of the Worktrees view: a board built from the demo projects, their worktrees in ./mock and a few more trees with fixed states (changes, merged, pushed, locked, detached, a folder that is gone), so every badge and every reason a removal is refused can be seen.
- `mock.ts`: Implements the in-browser mock of the main process API with realistic project data.
- `monaco.ts`: Configures Monaco workers, editor motion options, and application themes.
- `narrow.ts`: This hook tells the renderer whether the window is narrower than the kit's 48rem breakpoint.
- `paste-paths.ts`: File paths as one paste for the input line of an agent in a terminal: no Enter, so a message can follow them, and a path with a space goes in quotes.
- `pasted-files.ts`: What the chat composer does with files on the clipboard.
- `prompt-starters.ts`: The context starters of the agent composer: the prompts offered while the input is empty, built from what the app knows about the folder the agent works in.
- `session-drop.ts`: Files dragged from the computer onto a session row in the sidebar of the Agents view: the session opens and gets them.
- `session-plan.ts`: What the New session dialog starts, as plain data.
- `session.ts`: Matches agent slash commands and formats durations and token counts.
- `settings-index.ts`: The index behind the search field of Settings: every stored setting with the title it has on screen and the section that holds it.
- `settings-section.ts`: Shared tab definitions and navigation helpers for the Settings view: opens one section (and optionally one tab inside it) from anywhere in the renderer by saving the choice in localStorage for a view that mounts now and dispatching one custom event for a Settings view or tab strip that is already open.
- `settings-tabs.ts`: Tab definitions and pure helpers for the split Settings sections, kept free of React and browser globals so both the renderer and Node tests share one source of truth.
- `shortcuts.ts`: Converts shortcut specifications into platform-specific labels.
- `stamp-watch.ts`: Reloads a view when the files it shows change, the way the Code view notices an edit on disk: a cheap stamp of the files (paths, sizes, modification times) is asked for at once, then every few seconds, only while the window is visible and focused, and again when the window comes back.
- `table-copy.ts`: Copies a Markdown table of a chat answer to the clipboard as tab-separated text, as HTML with a plain-text fallback, or as a PNG drawn on a canvas in the theme's text and border colours over the panel background.
- `theme.ts`: Applies theme variables and converts theme token colors for terminal and Monaco editors.
- `unread.ts`: Marking a seen agent session as unseen again.
- `update-text.ts`: The one-line description of each update state, shared by the Updates and the About and authors sections of Settings so both say the same thing.
- `visible-panes.ts`: Tells which agent panes are on the screen of the app right now.
- `visible-poll.ts`: Repeats a read while the page is visible and never while it is hidden: the app's budget is no polling while the window or the view is hidden.
- `working-agents.ts`: Which agents are in a turn right now, for the question that stops them all: the panes that work, in a terminal or over ACP, and the chats with a running answer.

## `resources/cli/`

The `skribly` command and the `skribly mcp` server.

- `mcp-events.mjs`: Pure helpers for the milestone notifications of `skribly mcp`: a turn ended, an agent waits for the person, or a pull request changed.
- `skribly.mjs`: skribly: control of Skribly Agent from a terminal, from scripts and from other agents.

## `scripts/`

Build, release, screenshot and documentation scripts.

- `agent-plugin.mjs`: Writes the package @skribly/agent-plugin into packages/agent-plugin/dist/: the types and helpers a plugin of the extension API is written against (.docs/adr/0002-plugin-api.md), compiled by tsc from the very files the app uses (src/shared/plugin-api.ts, plugin-permissions.ts and plugin-sdk.ts), so the package and the app cannot disagree.
- `check-languages.mjs`: Browser check of the interface languages in the demo mode (the renderer on the data of src/renderer/src/lib/mock.ts).
- `demo-cast.mjs`: Writes src/renderer/src/lib/demo-cast.json, the Agent's copy of the shared demo cast of Skribly: the people, organisations, memberships, projects and labels of core's src/server/seed/cast.ts (exported by @skribly/core/server/seed, described in core's .docs/reference/demo-cast.md).
- `demo.mjs`: The shared server and helpers of the demo mode for screenshots (screenshots.mjs) and recordings (recordings.mjs): the interface runs in a plain browser on sample data (src/renderer/src/lib/mock.ts), so neither Electron nor real projects are needed.
- `i18n-extract.mjs`: Lists the Polish interface strings found in the sources that have no entry in en.json.
- `knowledge.mjs`: Writes the self-knowledge pack of Skribly Agent into resources/cli/knowledge/: a versioned description of how the Agent works and how it is extended, for coding agents that change or extend it.
- `measure.mjs`: Measures the light-app budgets of Skribly Agent (.docs/reference/budgets.md): it starts the built app (out/, from `npm run build`) or a packaged one (--app) with --measure several times, each from a fresh process on an empty temporary home and data folder, so the person's profile, `~/.skribly/control.json` and `skribly` command are never touched and no window stays open.
- `notices.mjs`: Writes THIRD_PARTY_NOTICES.md: the licence of every package Skribly Agent ships, with each licence text.
- `privacy-doc.mjs`: Writes .docs/reference/privacy.md from the privacy sheet (src/shared/privacy.ts) and the English dictionary, so the page cannot say anything the code does not.
- `recordings.mjs`: Short recordings for the README from the demo mode (data from src/renderer/src/lib/mock.ts), with the interface in English by default (SKRIBLY_DEMO_LANG=pl for Polish).
- `release-notes.mjs`: Release notes of one version: the short text in English and Polish of .docs/release-notes/<version>.md when there is one, its section of CHANGELOG.md, then the install notes in Polish and English: the download names of scripts/release.mjs, the one-line installers of agent.skribly.pl, what macOS (Gatekeeper) and Windows (SmartScreen) say about an unsigned app and how to get past it, and how to check SHA256SUMS.txt.
- `release-smoke.mjs`: Smoke test of a packaged Skribly Agent, run by the release workflow on each system after electron-builder.
- `release.mjs`: The release files of Skribly Agent in one place: the release home (the GitHub Releases of the public repository skribly/agent itself), the fixed download names beside the versioned installers, the update feeds and the checks the release workflow runs on them.
- `screenshots.mjs`: Screenshots for the README and .docs/how-to from the demo mode (the interface in a browser on the data of src/renderer/src/lib/mock.ts), first with the interface in English, then in Polish: a Polish file has the name of the English one with the ending -pl.
- `smoke-tracker-session.mjs`: Owner smoke script for W3-A-T18: exercises startAgentSession, updateAgentPlan, postAgentActivity (including a STATE.md handoff), and finishAgentSession against a local Skribly Tracker instance.
- `win-signed.mjs`: Puts the Windows installers signed by SignPath back into release/ and makes the update feed match them.
- `winget.mjs`: Writes the winget manifests of one published release: the version, installer and default locale files of Skribly.Agent, in the folder layout of microsoft/winget-pkgs.
