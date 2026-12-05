# Extension points

Every place where Skribly Agent is meant to be extended. The first ones need no code; the last ones are changes of
the Agent’s own source and follow the rules of the code. An extension never patches the installed app.

## A saved prompt

Id: `addition-prompt`

Reusable text a person sends into an agent pane with one click, per agent, technology or project.

How: Add it in Plugins & MCP → Extensions with the kind Prompt; it is a plain file in the extensions folder of the data folder.

Code: `src/shared/additions.ts`, `src/main/services/additions.ts`. Guide: `.docs/how-to/extensions.md`.

## A rule for the agent’s instructions

Id: `addition-rule`

Text added to TASK.md when a task is started from the app, for the agents and projects it is switched on for.

How: Add it in Extensions with the kind Rule and switch it on per project.

Code: `src/shared/additions.ts`, `src/main/services/additions.ts`. Guide: `.docs/how-to/extensions.md`.

## A skill folder

Id: `addition-skill`

A folder with a SKILL.md, copied into .claude/skills or .agents/skills of a project when it is switched on there.

How: Import the folder in Extensions with the kind Skill; switching it off removes only the copy Skribly wrote.

Code: `src/shared/additions.ts`, `src/main/services/additions.ts`, `src/main/services/skills.ts`. Guide: `.docs/how-to/extensions.md`.

## An MCP server entry

Id: `addition-mcp`

A stdio command or an http or sse address written into the configuration of the agents a person ticks.

How: Add it in Extensions with the kind MCP server; it holds names of environment variables, never their values.

Code: `src/shared/additions.ts`, `src/main/services/additions.ts`, `src/main/services/integrations.ts`. Guide: `.docs/how-to/mcp-servers.md`.

## A shell command

Id: `addition-command`

A command kept as text and typed into a new terminal of the project only after the person confirms the exact text.

How: Add it in Extensions with the kind Command.

Code: `src/shared/additions.ts`, `src/main/services/additions.ts`. Guide: `.docs/how-to/extensions.md`.

## A plugin of the extension API

Id: `plugin`

A folder with skribly-plugin.json and an ES module: commands, status items, task and tracker hooks, pipeline steps, audit rules, views, settings sections and languages, run in a hidden sandboxed window with declared and granted permissions only.

How: Write it in extensions/<name>/ of the data folder against @skribly/agent-plugin, then review and enable it; nothing runs before that.

Code: `src/shared/plugin-api.ts`, `src/shared/plugin-sdk.ts`, `src/main/services/plugins.ts`. Guide: `.docs/how-to/plugins.md`.

## A coding agent

Id: `agent`

A built-in agent definition, or a person’s own agent command (custom:<id>) with its start and resume arguments.

How: Own commands are added in Settings → Agents; a built-in agent follows "Adding an agent" in the worked examples.

Code: `src/main/services/agents.ts`, `src/main/services/detect.ts`. Guide: `.docs/how-to/development.md`.

## An issue tracker

Id: `tracker`

A TrackerClient (whoami, mine, get) behind the Tasks view, with its environment variables for agents.

How: Follow "Adding a tracker" in the worked examples.

Code: `src/main/services/trackers/index.ts`, `src/main/services/trackers/env.ts`. Guide: `.docs/how-to/tasks-and-trackers.md`.

## An audit rule

Id: `audit-rule`

A secret or code pattern, a lock file format, an SEO check or a WCAG fix hint of the Audits view.

How: Follow "Adding an audit rule" in the worked examples, with a positive and a negative test.

Code: `src/main/services/audits/rules.ts`, `src/main/services/audits/security.ts`, `src/main/services/audits/seo.ts`. Guide: `.docs/how-to/audits.md`.

## A pipeline

Id: `pipeline`

Several agents working on one goal in stages and parallel steps, handing over through handoff.md.

How: Build it in the Pipelines view; it is stored per project and needs no code.

Code: `src/main/services/pipelines.ts`. Guide: `.docs/how-to/pipelines.md`.

## agent-skills skills per project

Id: `skills`

The skills of agent-skills installed, enabled and trained per project through the agent-skills CLI.

How: Use the Skills view; the Agent reads everything from the CLI’s JSON output, so it and the CLI always agree.

Code: `src/main/services/skills.ts`, `src/main/services/skills-cli.ts`. Guide: `.docs/how-to/skills.md`.

## The MCP servers of every agent

Id: `mcp-servers`

One list of the MCP servers each agent has configured, a health check and copying an entry to another agent.

How: Use Plugins & MCP → MCP servers; every write makes a backup first.

Code: `src/main/services/integrations.ts`, `src/main/services/mcp-health.ts`. Guide: `.docs/how-to/mcp-servers.md`.

## A theme

Id: `theme`

The kit’s light, dark and contrast themes and editor themes from VS Code, Cursor, Windsurf, VSCodium and Open VSX.

How: Pick or import one in the Themes view; a new built-in theme must pass the contrast tests in test/themes.test.ts.

Code: `src/shared/themes.ts`, `src/main/services/themes.ts`. Guide: `.docs/how-to/themes.md`.

## A language file

Id: `language`

A translation of the interface, shipped in src/renderer/src/i18n/locales/ or added by a person in Settings.

How: Follow "Languages and translation" in the worked examples; every key of en.json, with the same placeholders.

Code: `src/renderer/src/i18n/en.json`, `src/renderer/src/i18n/locales/index.ts`, `src/main/services/user-languages.ts`. Guide: `.docs/how-to/languages.md`.

## A setting

Id: `setting`

A choice saved in settings.json with a default and a reset, found by the Settings search and carried by an export.

How: Add the key with its default, its control in the matching Settings section and its line in the settings reference.

Code: `src/shared/preferences.ts`, `src/main/services/settings.ts`. Guide: `.docs/reference/settings.md`.

## The agent guard

Id: `agent-guard`

The hook that asks before dangerous commands and the command groups agents may run without asking.

How: Change the groups in Settings; a new agent format follows the existing writers in agent-guard.ts.

Code: `src/shared/agent-guard.ts`, `src/main/services/agent-guard.ts`. Guide: `.docs/how-to/agent-guard.md`.

## The skribly command and skribly mcp

Id: `cli`

Control of the app from a terminal, a script or another agent, and the MCP server with read tools by default.

How: A new command or tool is a method of the control API in control.ts and an entry in skribly.mjs; read tools stay read-only.

Code: `resources/cli/skribly.mjs`, `src/main/services/control.ts`. Guide: `.docs/reference/cli-and-mcp.md`.

## The tray icon and menu

Id: `tray`

The tray icon with the state of the agents and its menu.

How: The tray is switched in Settings; its menu items live in tray-menu.ts with their texts in the language files.

Code: `src/main/tray-menu.ts`, `src/main/services/tray-state.ts`. Guide: `.docs/reference/settings.md`.

## An API method between the interface and the main process

Id: `api-method`

A typed IPC method: the Api type, its handler and its demo counterpart.

How: A change of the Agent’s own source: follow "Adding an API method" in the worked examples; a missing place fails the typecheck.

Code: `src/shared/types.ts`, `src/main/ipc.ts`, `src/renderer/src/lib/mock.ts`. Guide: `.docs/how-to/development.md`.

## A view

Id: `view`

A screen of the activity bar, one file per view, built on the @skribly/ui kit.

How: A change of the Agent’s own source: a new file in views/, the kit’s controls, keyboard use and axe in every theme.

Code: `src/renderer/src/views/Home.tsx`, `src/renderer/src/App.tsx`. Guide: `.docs/reference/architecture.md`.
