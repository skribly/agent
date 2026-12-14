<!-- Copied from .docs/reference/settings.md by scripts/knowledge.mjs. -->

# Settings reference

Every setting of Skribly Agent: its key, its default, where it is changed and what it does. They are stored in
`settings.json` in the app's data folder; the defaults live in `src/main/services/settings.ts`, and a value the app does
not know falls back to its default.

The search field at the top of **Settings** finds every setting below by its title (in the interface language or in
Polish), its section or its key, opens the section and moves the focus to the row (`src/renderer/src/lib/settings-index.ts`).
The whole file is the **Settings** section of an archive made in **Settings → Import and export**; settings that start
programs or open ports (`controlApi`, `customAgents`, `machines`, `shareBrowserWithAgents`, `cdpPort`) are never
taken from an archive.

← [Documentation index](../../../../../.docs/README.md)

## Your choices (each with a reset)

The choices that used to be fixed in the code. Their defaults and rules live in `src/shared/preferences.ts`; every row
in Settings has a reset button that writes the default back, and a stored value the app does not know falls back to
its default field by field. A new choice is added there, to the search index and here.

| Key                    | Default         | Where                                                                           | What it does                                                                                                                                                                                                                                                                                             |
| ---------------------- | --------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accent`               | `"theme"`       | Settings → Appearance and guide → Accent colour                                 | the accent of buttons, selection and focus: the theme's own or one of the kit's tones (`blue`, `green`, `violet`, `teal`, `magenta`); the contrast theme keeps its own                                                                                                                                   |
| `density`              | `"compact"`     | Settings → Appearance and guide → Interface density                             | `compact` is the dense desktop set of the kit, `comfortable` its larger controls and text                                                                                                                                                                                                                |
| `uiFont`               | `"kit"`         | Settings → Appearance and guide → Typeface                                      | `kit` is Inter from the Skribly kit, `system` the system's interface font                                                                                                                                                                                                                                |
| `startupView`          | `"home"`        | Settings → Layout and shortcuts → View at start                                 | the view shown after start: a view id or `last` (the view open at quit, never Settings)                                                                                                                                                                                                                  |
| `sidebar.docked`       | `false`         | Settings → Layout and shortcuts → Side panel pinned at start                    | the section panel stands beside the content instead of opening over it; the pin of the panel still changes it for the session                                                                                                                                                                            |
| `sidebar.labels`       | `true`          | Settings → Layout and shortcuts → Labels under rail icons                       | the names of the sections under the icons of the rail                                                                                                                                                                                                                                                    |
| `sidebar.width`        | `"normal"`      | Settings → Layout and shortcuts → Side panel width                              | `narrow` 13 rem, `normal` 15 rem, `wide` 18 rem                                                                                                                                                                                                                                                          |
| `panels.perTab`        | `3`             | Settings → Layout and shortcuts → Panels in one tab                             | how many agent and terminal panels a tab holds before the next one opens in a new tab (1–6)                                                                                                                                                                                                              |
| `panels.split`         | `"row"`         | Settings → Layout and shortcuts → A new panel goes                              | `row` puts a new panel beside the others, `col` below them                                                                                                                                                                                                                                               |
| `panels.dockAtStart`   | `"last"`        | Settings → Layout and shortcuts → Agent panel at start                          | `last` opens the right-hand agent panel as it was at quit, `open` and `closed` always                                                                                                                                                                                                                    |
| `panels.dockWidth`     | `400`           | Settings → Layout and shortcuts → Agent panel width, the panel's edge           | the width of the agent panel in px (320–760); dragging its edge saves it                                                                                                                                                                                                                                 |
| `shortcuts.palette`    | `"mod+k"`       | Settings → Layout and shortcuts → Command palette                               | opens the palette; `mod+shift+p` always works too. `mod` is Command on macOS and Ctrl elsewhere. A chord needs `mod` or `ctrl` (or is an F key), may not be `mod+a/c/v/x/y/z/w/q`, `mod+shift+z`, `mod+shift+p` or `mod+1…9`, and belongs to one action; chords that clash all go back to their defaults |
| `shortcuts.dock`       | `"mod+shift+a"` | Settings → Layout and shortcuts → Agent panel                                   | opens and closes the agent panel                                                                                                                                                                                                                                                                         |
| `shortcuts.inbox`      | `"mod+shift+u"` | Settings → Layout and shortcuts → Attention inbox                               | opens the attention inbox                                                                                                                                                                                                                                                                                |
| `shortcuts.sidebar`    | `"["`           | Settings → Layout and shortcuts → Fold or unfold the sidebar                    | one character without a modifier that folds the rail's panel                                                                                                                                                                                                                                             |
| `shortcuts.viewDigits` | `true`          | Settings → Layout and shortcuts → Views under digits                            | `mod+1` … `mod+9` open the views in the order of the rail                                                                                                                                                                                                                                                |
| `defaultModels`        | `{}`            | Settings → Agents → Default model                                               | per agent id, the model a new session starts with when none is chosen; a resumed session keeps its own. Names are checked before they reach a command line                                                                                                                                               |
| `notifyEvents.blocked` | `true`          | Settings → Editor and notifications → When an agent waits for a decision        | a system notification when a session out of sight waits for you                                                                                                                                                                                                                                          |
| `notifyEvents.done`    | `true`          | Settings → Editor and notifications → When an agent finishes a turn             | a system notification when a session out of sight finishes its turn                                                                                                                                                                                                                                      |
| `notifyEvents.toasts`  | `true`          | Settings → Editor and notifications → Messages in the window                    | a short message in the corner of the window for those two events                                                                                                                                                                                                                                         |
| `tray.show`            | `true`          | Settings → Editor and notifications → Tray icon                                 | the icon in the menu bar or system tray, with the waiting count and its menu                                                                                                                                                                                                                             |
| `tray.closeToTray`     | `false`         | Settings → Editor and notifications → A closed window keeps the app in the tray | Windows and Linux: closing the window leaves the app and its agents running in the tray. macOS always keeps the app                                                                                                                                                                                      |
| `formats.date`         | `"auto"`        | Settings → Editor and notifications → Date format                               | `auto` follows the interface language; `dmy` 31.12.2026, `mdy` 12/31/2026, `iso` 2026-12-31. Dates with month names keep the language                                                                                                                                                                    |
| `formats.time`         | `"auto"`        | Settings → Editor and notifications → Time format                               | `auto` follows the language; `h23` is the 24-hour clock, `h12` the 12-hour one                                                                                                                                                                                                                           |
| `formats.number`       | `"auto"`        | Settings → Editor and notifications → Number format                             | the separators of full numbers: `space` 1 234,5, `comma` 1,234.5, `dot` 1.234,5, `apostrophe` 1'234.5; short token counts keep the language                                                                                                                                                              |

## Look and language

| Key             | Default                           | Where                                                          | What it does                                                                                 |
| --------------- | --------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `language`      | `"pl"`                            | title bar language select, Settings → Language and translation | the interface language, `system` for the system's; see [Languages](../../../../../.docs/how-to/languages.md)   |
| `theme`         | `"system"`                        | Settings → Appearance and guide → Theme mode, title bar        | `light`, `dark`, `contrast` or `system`                                                      |
| `fontSize`      | `13`                              | Settings → Appearance and guide → Text size                    | the text size of the interface, editor and terminals in px (12–16)                           |
| `customThemes`  | `false`                           | Appearance view → Themes from editors and Open VSX             | uses an imported VS Code or Open VSX theme over the kit's colours                            |
| `lightTheme`    | `"builtin:skribly-light"`         | Appearance view                                                | the day theme when `customThemes` is on                                                      |
| `darkTheme`     | `"builtin:skribly-dark"`          | Appearance view                                                | the night theme when `customThemes` is on                                                    |
| `tourDone`      | `false`                           | Settings → Appearance and guide → Show the guide at next start | whether the guided tour was shown                                                            |
| `accessibility` | see `src/shared/accessibility.ts` | Settings → Accessibility                                       | text size, contrast, motion, focus and the other reader settings of the Skribly sites' panel |

## Agents, sessions and tasks

The **ACP Registry** section lists the agents of the official Agent Client Protocol registry with their read-only install text. It is not a stored setting: the list is fetched from cdn.agentclientprotocol.com when the section opens. **Install** shows the package install command (`npm install -g` for an `npx` agent, `uv tool install` for a `uvx` agent) and runs it in the install terminal only after the confirmation; an agent shipped as a binary archive has no Install button.

| Key                   | Default                  | Where                                               | What it does                                                                                                                                                                                                                  |
| --------------------- | ------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `defaultAgent`        | `"claude"`               | Settings → Agents → Default agent                   | the agent suggested for tasks, audits, skills and commit fixes                                                                                                                                                                |
| `customAgents`        | `[]`                     | Settings → Agents → Custom agents                   | agents started from your own command line                                                                                                                                                                                     |
| `stageModels`         | `{}`                     | Settings → Agents → Models by task size             | the model and effort per agent for the stages of a task                                                                                                                                                                       |
| `startQueueLimit`     | `2`                      | Settings → Agents → How many sessions start at once | the start queue of task sessions                                                                                                                                                                                              |
| `compactAt`           | `150000`                 | Settings → Agents → Offer to compact from           | the context size in tokens from which the bar of an idle Claude Code session (terminal or chat) shows **Compact** (types `/compact`); also at 80% of a known context window; `0` never; one of 100000, 150000, 200000, 300000 |
| `autoCompact`         | `false`                  | Settings → Agents → Compact automatically           | when a Claude Code turn ends at or above `compactAt`, or at 80% of a known context window, `/compact` is typed into the session (terminal or chat) once, until its context falls below the threshold again                    |
| `prompts.suggestions` | `true`                   | Settings → Agents → Prompt suggestions              | the composer of an agent suggests skills after `/`, saved prompts and starters ([Prompt suggestions](../../../../../.docs/how-to/prompt-suggestions.md)); off, `/` shows the plain command list                                                 |
| `prompts.library`     | `[]`                     | Settings → Agents → Saved prompts, composer         | the saved prompts: `id`, `title`, `text`, `updatedAt` and, for a prompt of one project, `projectId`; at most 300, newest first                                                                                                |
| `restoreSessions`     | `true`                   | Settings → Sessions & control                       | panes come back after a restart                                                                                                                                                                                               |
| `keepSessions`        | `false`                  | Settings → Sessions & control                       | agents keep running in tmux after the app quits                                                                                                                                                                               |
| `worktreesDir`        | `""`                     | Settings → Sessions & control                       | the folder for new worktrees; empty is next to the repository                                                                                                                                                                 |
| `machines`            | `[]`                     | Settings → Sessions & control → SSH machines        | the machines a pane can start on over SSH                                                                                                                                                                                     |
| `controlApi`          | `true`                   | Settings → Sessions & control → Local control API   | the local API behind the `skribly` command and MCP server                                                                                                                                                                     |
| `trackerWatch`        | `true`                   | Settings → Task trackers                            | watches the trackers for changes to your tasks                                                                                                                                                                                |
| `cost`                | see `src/shared/cost.ts` | Settings → Cost                                     | showing cost, currency, plans, subscription limits in the title bar (`limits`), budgets and prices                                                                                                                            |

## Editor, notifications and tools

| Key                      | Default                                         | Where                                     | What it does                                                                      |
| ------------------------ | ----------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------- |
| `editor`                 | `"vscode"`                                      | Settings → Editor and notifications       | the editor files open in: `vscode`, `cursor`, `windsurf` or `none` (the system's) |
| `notifications`          | `true`                                          | Settings → Editor and notifications       | the master switch of system notifications                                         |
| `quiet.sound`            | `false`                                         | Settings → Editor and notifications, tray | a sound with a notification                                                       |
| `quiet.mutedAgents`      | `[]`                                            | Settings → Editor and notifications       | agents whose sessions never notify                                                |
| `quiet.mutedProjects`    | `[]`                                            | Settings → Editor and notifications       | projects whose sessions never notify                                              |
| `skillsRepoUrl`          | `"https://github.com/skribly/agent-skills.git"` | Settings → Skills repository              | where skills come from                                                            |
| `shareBrowserWithAgents` | `false`                                         | Settings → Browser for agents             | agents drive the preview browser over the DevTools Protocol                       |
| `cdpPort`                | `9333`                                          | Settings → Browser for agents → Port      | the DevTools Protocol port (1024–65535)                                           |
| `docker`                 | `{ "enabled": true, "notifyOn": [...] }`        | Settings → Docker                         | container monitoring and the events that alert                                    |
| `agentGuard`             | see `src/shared/agent-guard.ts`                 | Settings → Command guard                  | ask before dangerous agent commands                                               |
| `networkOff`             | `false`                                         | Settings → Privacy and network            | the app makes no network calls of its own                                         |
| `systemCertificates`     | `true`                                          | Settings → Privacy and network            | trusts the system's certificate store                                             |
| `historyConsent`         | `{}`                                            | Settings → Privacy and network            | per-agent consent before the app reads history files                              |

The managed policy is not a Settings key. It is read from `<dataDir>/policy.json`, optional `~/.skribly/policy.json`, and `.skribly/policy.json` in the project (see [ADR 0004](../../../../../.docs/adr/0004-managed-policy.md)). Settings → Command guard shows the effective caps and edits only the machine file.

## Updates

| Key             | Default    | Where                                     | What it does                                                                                                                                    |
| --------------- | ---------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `autoUpdate`    | `true`     | Settings → Updates → Update automatically | checks the GitHub Releases of `skribly/agent` 8 s after start and every 4 hours, downloads in the background and installs when the app quits    |
| `updateChannel` | `"stable"` | Settings → Updates → Test releases (beta) | `"beta"` also installs prereleases (`v<version>-beta.<n>`); see [Updates and releases](../../../../../.docs/how-to/updates-and-releases.md#how-auto-update-works) |

## Experimental

**Settings → Experimental** holds the features that pass their tests but could not be tried against the real tool they
depend on. Every switch is off by default, and a feature works only after its switch is turned on. The list lives in
`src/shared/settings-experimental.ts`; a new switch is added there, here and in `CHANGELOG.md`.

| Key                       | Default | What turning it on does                                                                                                                                                                                                                                                                                | Why it is experimental                                                                                  |
| ------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `experimental.codexGuard` | `false` | Settings → Command guard shows a Codex card, and the guard may write `~/.codex/rules/skribly.rules` ([Agent guard](../../../../../.docs/how-to/agent-guard.md#notes-per-agent)). Off, Codex is left out of every preview and apply; rules written earlier stay removable.                                                | the `prefix_rule` format follows the Codex documentation and was not checked against an installed Codex |
| `experimental.wslPanes`   | `false` | Settings → Projects shows **WSL (Windows)**, and the panes of a project with it on start in a WSL distribution ([Worktrees](../../../../../.docs/how-to/worktrees.md#windows-panes-in-wsl)). Off, the setting is hidden (unless a project already has it on) and panes start in Windows.                                 | it could not be tried on a real WSL                                                                     |
| `experimental.sessionMcp` | `false` | every Claude Code and Codex pane the app starts gets the Skribly MCP server (`skribly mcp`, read-only) through its own flags (`--mcp-config` for Claude Code, `-c mcp_servers.skribly.*` for Codex); no agent configuration file is written. Off, panes start with the agents' own configuration only. | the flags follow the agents' documentation and were not tried against installed agents                  |

## Kept outside settings.json

A few conveniences stay in the browser storage of the window, because they belong to one installation and are not
worth carrying in an archive: the open Settings section, the last view (for `startupView: "last"`), the last project,
the open state of the agent panel (for `panels.dockAtStart: "last"`) and the rail's pin.

Agent state from hooks (Settings → Sessions & control) is not a setting either. It is on for an agent while Skribly's
entries are in the `hooks` key of its settings file, four for Claude Code and Gemini CLI: UserPromptSubmit, PostToolUse, Notification and Stop in
Claude Code's `settings.json`, BeforeAgent, AfterTool, Notification and AfterAgent in Gemini CLI's
`~/.gemini/settings.json` (or under `GEMINI_CLI_HOME`); five for Codex (UserPromptSubmit, PostToolUse,
PermissionRequest, Stop, Interrupt) in `~/.codex/hooks.json` (or under `CODEX_HOME`), run in the background, which
Codex starts only after the person trusts them in its `/hooks` view. The hook script and `agent-hooks/endpoint.json` (port and
per-install secret, readable by its owner only) live in the data folder. With it on, the pane shows "Waiting for you" on
a permission or other notification and ends the turn when the agent loop stops, as reported by the agent itself; the
screen still decides when no hook has spoken, after the person types, after 30 minutes, and whenever an approval prompt
is on screen.

There is no separate Cursor hook. The newer terminal CLI that Cursor's documentation now points to (the "Terminal UI" of
Grok Build, `docs.grok.com`) reads Claude Code's `.claude/settings.json` hooks as well as its own `~/.grok/hooks/*.json`
(see [its hooks page](https://docs.grok.com/build/features/hooks)), and it has the same event names, UserPromptSubmit,
PostToolUse, Notification and Stop. So with Claude Code's hooks turned on, a pane that runs that CLI may already report
its state through the same script and endpoint. This was read from that page and not tried against an installed
binary, and the page says project hooks need a trust step there; Skribly writes nothing under `~/.grok`.

## Not in the app yet

- **Moving a task between folders.** A task started in a worktree of the pool keeps that worktree until it is released;
  moving a running task to another folder, or swapping two tasks' folders, is not built. Nothing in the interface
  offers it, so there is no switch for it.
