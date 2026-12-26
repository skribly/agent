<!-- Copied from .docs/reference/architecture.md by scripts/knowledge.mjs. -->

# Architecture

Skribly is an Electron app with two worlds: the main process (Node) holds the terminals and runs agents, git,
trackers and audits, while the interface (React) only sees a single `Api` type contract called over IPC. This page
describes the processes, the contract, the service map and the data files.

← [Documentation index](../../../../../.docs/README.md)

## Processes

```mermaid
flowchart LR
  subgraph R["Interface (renderer): React 19, zustand"]
    V[Views] --> A["api (Proxy) — src/renderer/src/lib/api.ts"]
    WV["webview: preview and profiles"]
  end
  subgraph P["Preload (contextIsolation)"]
    B["window.skribly: invoke, on, pathForFile, platform"]
  end
  subgraph M["Main process (Electron, Node)"]
    I["ipc.ts: Api handler map"]
    S[Services src/main/services]
    BUS["bus.ts: emit(event)"]
  end
  A -->|"ipcRenderer.invoke('skribly:invoke', method, args)"| B --> I --> S
  S --> BUS -->|"'skribly:event' (name, data)"| B --> V
  S --> PTY[(node-pty: shells and agents)]
  S --> CLI[(git, claude, codex, …)]
  S --> NET[(trackers, OSV, Open VSX, GitHub)]
``````

| Process                              | Responsibility                                                                                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Main** (`src/main/index.ts`)       | window (1480×920, min. 1080×680, no system frame), tray, single-instance lock, loading `PATH` from the login shell, IPC registration, auto-updates, CDP port (before `ready`), killing all terminals on exit |
| **Preload** (`src/preload/index.ts`) | the `window.skribly` bridge with four members: `invoke`, `on`, `pathForFile`, `platform`. The interface has no access to Node.                                                                               |
| **Interface** (`src/renderer`)       | views, state (zustand), xterm.js, Monaco, React Flow, Recharts                                                                                                                                               |
| **Webview**                          | preview and agent tabs in separate `persist:*` partitions, no preload and no Node                                                                                                                            |
| **Hidden audit window**              | offscreen, sandboxed, `audit` partition: axe-core and SEO data collection                                                                                                                                    |

## IPC contract

`src/shared/types.ts` is the single source of truth:

- the `Api` interface: every method has a handler in the `handlers: Api` object in `src/main/ipc.ts`, so TypeScript
  won't let you add a method without a handler,
- the `Events` interface: events from the main process to the interface.

A single call is `ipcRenderer.invoke('skribly:invoke', method, arguments)`. An error from the main process comes back
as an exception with a readable message (the Electron prefix is stripped in `api.ts`).

| Group                 | Methods                                                                                                                                                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App                   | `appInfo`, `settingsGet`, `settingsSet`, `openInEditor`, `openExternal` (http/https only), `revealPath`, `dashboard`, `shotSave`                                                              |
| Projects              | `projectsList`, `projectAdd`, `projectUpdate`, `projectRemove`, `projectDetectConfig`                                                                                                         |
| Agents and terminals  | `agentsDetect`, `termCreate`, `termList`, `termWrite`, `termResize`, `termKill`, `termBuffer`, `termBroadcast`, `termSeen`, `termExplain`, `termRead`, `termRename`, `layoutGet`, `layoutSet` |
| Worktrees and control | `worktreeList`, `worktreeCreate`, `worktreeRemove`, `controlInfo`, `controlInstallCli`, `skillInstallSkribly`                                                                                 |
| Chat                  | `chatSend`, `chatStop`                                                                                                                                                                        |
| Trackers and tasks    | `trackersList`, `trackerSave`, `trackerRemove`, `trackerTest`, `tasksMine`, `taskGet`, `taskStart`, `localTasks`                                                                              |
| Git                   | `gitStatus`, `gitDiff`, `gitStage`, `gitDiscard`, `gitLog`, `gitBranches`, `gitCheckout`, `gitCommit`, `gitPush`, `gitPull`, `commitPropose`, `commitRefine`, `commitHookInstall`             |
| Files                 | `filesTree`, `fileRead`, `fileWrite`, `fileStat`, `searchText`                                                                                                                                |
| Skills and docs       | `skillsState`, `skillsSync`, `skillsInstalled`, `skillsInstall`, `skillsProfile`, `docsGenerate`                                                                                              |
| Audits                | `auditSecurity`, `auditWeb`, `auditToPrompt`                                                                                                                                                  |
| Themes                | `themesList`, `themeLoad`, `marketSearch`, `marketInstallTheme`, `extensionsInstalled`, `extensionInstallInEditor`                                                                            |
| Pipelines             | `pipelinesList`, `pipelineSave`, `pipelineRemove`, `pipelineRun`, `pipelineStop`, `pipelineRuns`                                                                                              |
| Claude                | `pluginsCatalog`, `pluginToggle`, `pluginInstall`, `pluginUninstall`, `mcpList`, `mcpToggle`, `mcpAdd`, `mcpRemove`, `designDownloads`, `designImport`                                        |
| Updates               | `updateCheck`, `updateInstall`                                                                                                                                                                |

| Event             | When                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------- |
| `term:data`       | new terminal output                                                                             |
| `term:status`     | `TerminalInfo` changed (state, title); new sessions from the CLI and pipelines also arrive here |
| `term:exit`       | the terminal process exited                                                                     |
| `term:attention`  | a background session is waiting for a decision or has finished its turn                         |
| `chat:event`      | text, tool, error or end of a chat reply                                                        |
| `pipeline:update` | pipeline progress                                                                               |
| `update:state`    | update state                                                                                    |
| `notify:click`    | a system notification was clicked                                                               |
| `theme:system`    | the system switched between light and dark mode                                                 |
| `design:download` | a file was downloaded in the Claude tab                                                         |

## Service map

| File in `src/main/services`       | Job                                                                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pty.ts`                          | node-pty sessions, output buffer (400 kB), states, notifications, broadcast, reading without ANSI                                                                |
| `detect.ts`                       | an invisible xterm terminal per session, per-agent screen rules, detecting the agent from the process, a pure state-transition function                          |
| `native-sessions.ts`              | finding agents' native session IDs (for resuming)                                                                                                                |
| `control.ts`                      | local control API (HTTP JSON-RPC on `127.0.0.1`, token) for the CLI and MCP                                                                                      |
| `cli-shim.ts`, `skribly-skill.ts` | installing the `skribly` command in `PATH` and the "skribly" skill in the project                                                                                |
| `agents.ts`                       | agent definitions (commands, installation, headless-mode flags), detection and versions                                                                          |
| `headless.ts`                     | running an agent headless and parsing JSON streams (Claude, Cursor, Codex)                                                                                       |
| `chat.ts`                         | chat as successive headless calls with a session ID                                                                                                              |
| `worktrees.ts`                    | `git worktree list/add/remove`                                                                                                                                   |
| `projects.ts`                     | project list and convention detection                                                                                                                            |
| `git.ts`                          | status (porcelain v2), diffs, index, log, branches, commit, push, pull, `info/exclude`                                                                           |
| `commit.ts`                       | commit proposal, stripping AI trailers, `commit-msg` hook                                                                                                        |
| `files.ts`, `search.ts`           | file tree, reading and writing within the project bounds, search (ripgrep or Node)                                                                               |
| `tasks.ts`                        | `TASK.md`, `STATE.md`, task branch, local tasks                                                                                                                  |
| `tracker-replies.ts`              | answers from the issue page of Skribly Tracker, behind a switch of their own, handed to the agent between turns                                                  |
| `tracker-target.ts`               | the tracker account a task may be reported to: the one it came from, if the project still uses it                                                                |
| `typed-input.ts`                  | whether a pane holds text a person typed and did not send                                                                                                        |
| `agent-consent.ts`                | whether an agent asks before it acts, from the mode in its own session file                                                                                      |
| `tracker-work-links.ts`           | branch, commits and pull request of a task as links in Skribly Tracker                                                                                           |
| `trackers/*`                      | Jira, Redmine, GitHub, GitLab and Linear clients; shared `http.ts`; `env.ts` (variables for agents)                                                              |
| `pipelines.ts`                    | pipelines, stages, `handoff.md`                                                                                                                                  |
| `skills.ts`, `docs.ts`            | agent-skills repository, installation, adaptation, `.docs/`                                                                                                      |
| `audits/*`                        | rules, OSV, axe-core, SEO                                                                                                                                        |
| `integrations.ts`                 | Claude plugins, MCP servers, Claude Design                                                                                                                       |
| `themes.ts`                       | themes from editors and Open VSX, extension installation                                                                                                         |
| `dashboard.ts`, `usage.ts`        | dashboard: commits from 14 days, Claude and Codex tokens from session files (all files, one count per message, four kinds apart, local days, read incrementally) |
| `settings.ts`, `updater.ts`       | settings with defaults, electron-updater                                                                                                                         |

Helpers: `env.ts` (login shell environment, `which`, `run` without a shell with time and size limits),
`store.ts` (JSON files and secrets), `bus.ts` (events), `startup.ts` (the start order: the window opens beside the
login shell, and IPC requests, pane restore, the control API and the Docker watcher wait for one shared promise).

## A terminal from click to screen

```mermaid
sequenceDiagram
  participant UI as Agents view
  participant M as pty.ts
  participant P as node-pty
  UI->>M: termCreate({ kind: 'claude', cwd, prompt })
  M->>P: spawn($SHELL -l)
  M->>P: (after 400 ms) type "claude '<prompt>'"
  P-->>M: data
  M-->>UI: term:data, term:status (working)
  Note over M: 2.5 s of silence
  M-->>UI: term:status (done)
  UI->>M: termSeen (pane visible, window focused)
  M-->>UI: term:status (idle)
``````

## Data files

The data directory is `app.getPath('userData')`: on macOS `~/Library/Application Support/Skribly Agent`, on
Windows `%APPDATA%\Skribly Agent`, on Linux `~/.config/Skribly Agent`; installs from before the rename keep
their folder ([details](../../../../../.docs/how-to/updates-and-releases.md#upgrading-from-the-previous-name)). The exact path is shown in
**Settings → Updates → Data directory**. The `SKRIBLY_DATA_DIR` variable overrides it. Every JSON file is written
via a temporary file and `rename`, so an interrupted write never leaves a truncated file.

| File / directory                | Contents                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `settings.json`                 | settings (`Settings`)                                                                                        |
| `projects.json`                 | projects and their conventions                                                                               |
| `trackers.json`                 | tracker accounts without keys                                                                                |
| `secrets.json`                  | tracker keys encrypted with `safeStorage` (base64)                                                           |
| `layout.json`                   | tabs, splits, active area                                                                                    |
| `sessions.json`                 | list of panes to restore after a restart (directory, kind, name, worktree, native agent session)             |
| `tracker-replies.json`          | the open Tracker session of each pane, its tracker account and the ids of the messages its agent already got |
| `tracker-message-projects.json` | projects that take messages from the issue page                                                              |
| `tracker-work-links.json`       | links already written to Skribly Tracker, per task                                                           |
| `pipelines.json`, `runs.json`   | custom pipelines, the last 30 runs                                                                           |
| `mcp-stash.json`                | configurations of disabled MCP servers                                                                       |
| `design-downloads.json`         | the last 30 downloads from Claude Design                                                                     |
| `i18n-<code>.json`              | machine translations of the interface, cached per language                                                   |
| `user-languages.json`           | the user's own languages and fixes (Settings, "Translate the Agent"), keyed by the Polish text               |
| `agent-skills/`                 | clone of the skills repository                                                                               |
| `themes/`                       | themes downloaded from Open VSX                                                                              |
| `shots/`                        | browser screenshots taken with no project selected                                                           |
| `bin/`                          | copy of the `skribly` command used by the `PATH` installer                                                   |
| `session-presets.json`          | session layouts imported from Herdr ([Import and export](../../../../../.docs/how-to/import-export.md))                        |
| `backups/import-<time>/`        | copies of what an archive import replaced                                                                    |

Outside the data directory:

| Path                                                                    | Contents                                                     |
| ----------------------------------------------------------------------- | ------------------------------------------------------------ |
| `~/.skribly/worktrees/<repo>/<branch>`                                  | agent worktrees (default)                                    |
| `~/.skribly/control.json`                                               | port, token, pid and version of the control API (mode `600`) |
| `~/Downloads/Skribly Design/`                                           | exports from Claude Design                                   |
| `<project>/.skribly/tasks/<KEY>/`                                       | `TASK.md`, `STATE.md`, `meta.json`                           |
| `<project>/.skribly/runs/<id>/handoff.md`                               | pipeline handoffs                                            |
| `<project>/.skribly/design/…`, `.skribly/shots/`, `.skribly/handoff.md` | Claude Design packages, screenshots, work handoff            |
| `<project>/.docs/`, `<project>/.tasks/workflow.md`                      | documentation and conventions from agents (at your request)  |
| `<project>/.git/info/exclude`                                           | `.skribly/` entry (local `.gitignore`)                       |
| `<git-common-dir>/hooks/commit-msg`                                     | hook without AI trailers (at your request)                   |

## Technologies

Electron 45, electron-vite, Vite, React 19, TypeScript, zustand, xterm.js, `@lydell/node-pty`, Monaco (bundled, no
CDN), `@xyflow/react`, Recharts, axe-core, fflate, jsonc-parser, marked + DOMPurify, electron-updater,
electron-builder, Vitest, Playwright (screenshots only).
