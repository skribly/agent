# Skribly documentation

This is the full documentation for Skribly Agent, a desktop IDE built around AI agents. Start with
[Getting started](how-to/getting-started.md). Every page opens with a short summary and "How to" steps.

← [Project README](../README.md)

## For users

| Page                                                   | What it covers                                                                                                                                        |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Getting started](how-to/getting-started.md)           | Installing on macOS, Windows and Linux, the tour, your first project, tracker, agent and commit.                                                      |
| [Agents and workspaces](how-to/workspaces.md)          | Workspaces, tabs, splits, `Ctrl+B` shortcuts, agent states, notifications, resuming, SSH, broadcast, handoff and chat.                                |
| [The sidebar](how-to/sidebar.md)                       | The rail on the left edge: its sections, the panel that opens beside it, the title bar strip and the keyboard shortcuts.                              |
| [Session tools](how-to/session-tools.md)               | Pin and snooze, draft stash, rewind, goals, compaction, usage-limit badge, pull request watch, concurrency pools and the permission policy.           |
| [CLI and MCP](reference/cli-and-mcp.md)                | The `skribly` command and the `skribly mcp` server, which let agents launch other agents and wait for them.                                           |
| [Tasks and trackers](how-to/tasks-and-trackers.md)     | Jira, Redmine, GitHub, GitLab and Linear: URLs, tokens, permissions, "Start with an agent", `TASK.md` and `STATE.md`.                                 |
| [Code and git](how-to/code-and-git.md)                 | Editor, changes, branches, history graph, the commit suggestion algorithm and the hook that strips AI trailers.                                       |
| [Pipelines](how-to/pipelines.md)                       | Several agents working toward one goal: stages, parallel steps and `handoff.md`.                                                                      |
| [Usage cost](how-to/usage-cost.md)                     | The estimated cost next to the tokens: how it is made, why it can differ from the bill, currency, subscriptions, budgets and prices.                  |
| [Usage board](how-to/usage-board.md)                   | Tokens per day, agent and project for 7, 14 or 30 days, what each agent's files allow, "no data" and CSV export.                                      |
| [Prompt suggestions](how-to/prompt-suggestions.md)     | Suggestions while you type to an agent: project skills after `/`, saved prompts, starters from the task, the diff, a failing check and the open file. |
| [Session history](how-to/session-history.md)           | One list of the past sessions of your agents, search and filter, and how a session is resumed in its folder.                                          |
| [Worktrees](how-to/worktrees.md)                       | Every git worktree of every project in one list: state, merge, upstream, the pane in it, and safe removal.                                            |
| [Agent guard](how-to/agent-guard.md)                   | Ask before dangerous commands and command groups agents may run without asking, which files are written and how they are removed.                     |
| [Agent work](how-to/agent-work.md)                     | What the agents did on a day, one session on a timeline of messages, files, approvals and commits, and two sessions side by side.                     |
| [Resources](how-to/resources.md)                       | Memory, processor and ports of every pane's whole process tree beside free memory and swap, a warning when memory is short, and stopping one process. |
| [Plan](how-to/plan.md)                                 | The Plan view: the Markdown checkboxes of a project's plan files, done and open per file and heading, open items to the Code view or an agent.        |
| [Documents](how-to/documents.md)                       | The Documents view: README, changelog, `.docs/` and `docs/` as a tree, decision records as a table, safe read-only rendering and search.              |
| [Skills](how-to/skills.md)                             | Skills from [agent-skills](https://github.com/skribly/agent-skills): where they go for each agent, matching them to a project, and `.docs`.           |
| [Extensions](how-to/extensions.md)                     | Your own prompts, rules, skills, MCP servers and commands per agent or technology: scopes, team folder, switches per project, export and import.      |
| [Plugins](how-to/plugins.md)                           | Plugins of the extension API: the manifest, the nine kinds, permissions, the sandbox, enable, change, remove, profiles, the fork path.                |
| [Import and export](how-to/import-export.md)           | Export your data as one archive, import it on another computer, and import from Herdr and from your agents' own files.                                |
| [MCP servers](how-to/mcp-servers.md)                   | The MCP servers of every agent in one list, a health check of one server, copying an entry to another agent with a backup.                            |
| [Audits](how-to/audits.md)                             | Security (rules and OSV.dev), WCAG (axe-core) and SEO, and sending findings to agents.                                                                |
| [Browser](how-to/browser.md)                           | Preview, per-agent profiles, devices, screenshots and sharing over the Chrome DevTools Protocol.                                                      |
| [Claude](how-to/claude-integration.md)                 | Claude Code plugins, MCP server toggles, the Claude Design → code bridge and claude.ai shortcuts.                                                     |
| [Appearance](how-to/themes.md)                         | Themes from VS Code, Cursor, Windsurf, VSCodium and Open VSX, day/night mode and contrast.                                                            |
| [Languages and translation](how-to/languages.md)       | Twelve installed languages, fifty more by machine, right to left, translating the Agent yourself and sending a language back to the project.          |
| [Updates and releases](how-to/updates-and-releases.md) | How auto-update works, releases from a tag, the fixed download names and the notes for unsigned installers.                                           |
| [Code signing](how-to/code-signing.md)                 | Why the one-line installers, Homebrew and Scoop open with no warning, and the free SignPath route for Windows.                                        |
| [Microsoft Store package](how-to/store-package.md)     | The MSIX package for the Microsoft Store: what is ready, what the owner does, the texts for the submission and the limits.                            |
| [Install footprint](reference/install-footprint.md)    | Every path an install, an update and an uninstall create or remove on each system, and how to remove what stays.                                      |
| [Troubleshooting](how-to/troubleshooting.md)           | Agent not detected, node-pty, Gatekeeper, SmartScreen, AppImage, CDP port in use, tracker 401/403 and more.                                           |

## For Skribly developers

| Page                                                                 | What it covers                                                                                                                                                                                         |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Architecture](reference/architecture.md)                            | Processes, the IPC contract, service map, data files and diagrams.                                                                                                                                     |
| [Security and privacy](reference/security.md)                        | What is stored and where, `safeStorage`, CDP port scope, the control API token, the list of network connections.                                                                                       |
| [Electron checklist](reference/electron-checklist.md)                | The twenty items of Electron's security checklist, each marked as holding, fixed or open with the reason.                                                                                              |
| [Security audit, December 2026](reference/security-audit-2026-12.md) | An independent review of the secrets, the fuses, `skribly mcp`, the release path, the control API, the remote view and the updater, with its five fixed findings and what only a running app can show. |
| [Privacy sheet](reference/privacy.md)                                | Every network call, every folder outside the data folder and every local port, with when and why, written from the code's own list; the offline switch.                                                |
| [Project profile](reference/project-profile.md)                      | The fields of `.skribly/project.json` as core's schema defines them, how the Agent reads the file into TASK.md and the Project profile dialog, and what it skips.                                      |
| [Settings reference](reference/settings.md)                          | The update channel and the experimental switches, with their defaults, and what is not built yet.                                                                                                      |
| [Release home](how-to/release-home.md)                               | Releases in the public repository `skribly/agent`: what a release holds, the owner's setup, older installs.                                                                                            |
| [Update test of 1.1](reference/update-test-2026-11.md)               | The automated update test of every system against a local feed, and the table of the real update between two prereleases.                                                                              |
| [Release test of 1.1](reference/release-test-1.1.md)                 | Every check 1.1 passes before release, with its command and result, and the ones still open.                                                                                                           |
| [Development](how-to/development.md)                                 | Environment, scripts, tests, demo mode, screenshots, adding an agent, tracker or audit rule, code style.                                                                                               |
| [Light-app budgets](reference/budgets.md)                            | First paint, memory and polling when idle, with the limits a feature has to fit and how `npm run measure` checks them.                                                                                 |
| [Asset provenance](reference/assets.md)                              | Where every image, icon, font and screenshot in this repository comes from.                                                                                                                            |
| [Usage sources](reference/usage-sources.md)                          | What the usage board reads from each agent's files and what was found in each, checked on 2026-11-11.                                                                                                  |
| [Translation glossary](reference/translation-glossary.md)            | The product terms every translation keeps in English, the fixed words of each installed language, voice and format rules.                                                                              |
| [Architecture decisions](adr/README.md)                              | The index of the ADRs of this repository, with their status.                                                                                                                                           |

## Roadmap and archive

| Page                                    | What it covers                                                                   |
| --------------------------------------- | -------------------------------------------------------------------------------- |
| [Release notes](release-notes/1.4.1.md) | The short notes of 1.4.1 in English and Polish, the opening of its release page. |
| [TODO](TODO.md)                         | The roadmap of this repository (generated).                                      |
| [Archive](archive/DONE.md)              | Finished work, dated.                                                            |

## Conventions in these docs

- Button and view names are written exactly as they appear in the app (English UI), e.g. **Agents → New session**.
  The interface language is set with the globe in the title bar or in **Settings → Language and translation**; twelve
  languages are installed, others are machine-translated online and cached (see [Languages](how-to/languages.md)).
- `⌘` refers to macOS. On Windows and Linux use `Ctrl` instead.
- A `<!-- TODO: verify -->` comment in a page's source marks a sentence describing a feature that is still being built.
  The description follows the API contract (`src/shared/types.ts`) and the interface, but details may change.
