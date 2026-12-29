# Import and export

**Settings → Import and export** does two things: it writes your own data into one archive you can take to another
computer, and it reads what you already built in other tools (Herdr, and the rules, commands, skills and MCP entries
of your agents) and offers to bring it in. Every import shows a preview first, nothing is changed until you tick it,
and nothing leaves the machine.

← [Documentation index](../README.md)

![Settings, Import and export: the export sections, an archive import plan and a preview of an agent's files](../screenshots/import-export.jpg)

Everything on the page is a native checkbox, list or button: <kbd>Tab</kbd> moves, <kbd>Space</kbd> ticks, <kbd>Enter</kbd>
presses.

## Export your data

Tick what goes in and press **Export…**. You choose where the `.zip` is saved.

| Section    | What is in it                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------- |
| Projects   | Name, folder, colour, pin, archive mark and the settings of each project.                                             |
| Pipelines  | The pipelines you saved, with the layout of their steps. (Nothing when you only use the built-in ones.)               |
| Extensions | Your rules, prompts, skills, MCP entries and commands, with their agent or technology scope and the project switches. |
| Settings   | The app settings.                                                                                                     |
| Tasks      | The local tasks of your projects: `meta.json` and `STATE.md` of each folder in `.skribly/tasks`.                      |
| Usage      | The numbers of the activity heat map (a count per day). No commit messages, no e-mail addresses, no repository names. |

What is never in an archive: tokens, passwords and API keys (the tracker keys stay in the system keychain and are not
read), the values of the environment variables of MCP entries (an entry keeps the **names**; the extensions never held
values), the values of the MCP servers you switched off, and anything from the agents' own session logs. On top of
that every string of every file is checked, and one that looks like a secret, or sits under a key named like one
(`token`, `password`, `apiKey`, …), is replaced by `••••••`.

### Archive format

The format is open and documented here. An archive is a plain zip (deflate, no encryption) of this folder:

```
manifest.json
projects.json      only the sections you ticked
pipelines.json
extensions.json
settings.json
tasks.json
usage.json
```

`manifest.json`:

```json
{
  "format": "skribly-export",
  "version": 1,
  "appVersion": "1.0.412",
  "createdAt": "2026-11-11T09:30:00.000Z",
  "platform": "darwin",
  "sections": { "projects": { "file": "projects.json", "count": 3 } }
}
```

| File              | Shape                                                                                                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projects.json`   | `[{ name, path, color, pinned, archived?, config }]` (`config` holds the project's labels; `archived` is `true` only for an archived project)                                 |
| `pipelines.json`  | `[{ id, name, description, steps, layout }]`, the same objects the Pipelines view saves                                                                                       |
| `extensions.json` | `{ bundle, switches }`: `bundle` is the Extensions bundle (`format: "skribly-additions"`, see [Extensions](extensions.md)); `switches` is `[{ kind, name, scope, projects }]` |
| `settings.json`   | the settings object, secrets masked                                                                                                                                           |
| `tasks.json`      | `[{ projectPath, key, meta, state }]`                                                                                                                                         |
| `usage.json`      | `{ days, totalYear, week, streak, longestStreak, updatedAt }`                                                                                                                 |

A reader must refuse a `version` higher than the one it knows. Version 1 is the first.

## Import from an archive

**Choose an archive…** reads the file and shows a plan, section by section. Each line is one of:

| Status                | Meaning                                                                           |
| --------------------- | --------------------------------------------------------------------------------- |
| new                   | Not on this computer. Ticked by default.                                          |
| different from yours  | Exists here and differs. You tick it and choose **Keep mine** or **Take theirs**. |
| same                  | Already identical. Nothing to do.                                                 |
| skipped / information | Shown with the reason. It cannot be ticked.                                       |

Rules the import keeps:

- Nothing is written until you press **Import selected**. A line that differs is replaced only when it is ticked
  **and** set to **Take theirs**.
- Everything that is replaced is first copied to `backups/import-<time>/` in the app's data folder (one JSON file per
  replaced item, `{ "replaced": … }`), and the result tells you the folder.
- Extensions come in **switched off**. The project switches in the archive are listed but never applied: an extension
  changes what an agent does, so you switch it on yourself.
- Some settings are never taken from an archive, because they start programs, open a port or point at another machine:
  `controlApi`, `customAgents`, `machines`, `shareBrowserWithAgents`, `cdpPort` and `autoUpdateAgents`.
- A task is written only into a project that is on this computer. Take the project first, then import again.
- A new project that was archived arrives archived. A project that is already on this computer keeps its own archive mark.
- The usage numbers stay in the archive as a record; the app counts them again from your repositories.
- A broken file skips only its own section. An archive from a newer version of the app, or a file that is not an
  archive (or is damaged, too large, or has a name that would leave the folder), is refused with a message.

## Import from other tools

Each source is a small module with `detect()`, `preview()` and `apply()`. The app only **reads** the other tool's
files, only inside your home folder (a link that leads out of it is refused), and `apply()` rebuilds its items from
the files again, so only something the preview showed can be taken. The preview names the source file of every item.

| Source                                | Read from                                                                                                               | Becomes                                                                                                       |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Herdr (app)                           | `~/.local/state/herdr-core/*/docs.json` and `terminals.json`, `~/.config/herdr-core`, `~/.config/herdr-app/shared.json` | A project per space, a **session layout** per space and per template, a layout per agent in its launcher menu |
| Herdr (terminal)                      | `~/.config/herdr/session.json`                                                                                          | A project per workspace and a session layout from its tabs and pane labels                                    |
| Agents (rules, commands, skills, MCP) | See below                                                                                                               | [Extensions](extensions.md) scoped to the agent, with the source file named                                   |

The Herdr formats were learned from the files Herdr writes on a machine (the layout document is version 30 in the app
and 3 in the terminal one); no public format description was used, so a newer version is read as far as it is
understood and the preview says so.

- A session layout keeps for each pane its tab, a title, the folder, and the **program** (`claude`, `codex`, … or
  `shell`). Arguments are dropped: they can hold a task text or a token. Layouts appear under **Imported session
  layouts** and can be removed there.
- A folder outside your home folder is shown as skipped; add it by hand in Projects.

### What is read from the agents

| Agent       | Rules                                | Commands (as prompts)                                                 | Skills                        | MCP entries                                  |
| ----------- | ------------------------------------ | --------------------------------------------------------------------- | ----------------------------- | -------------------------------------------- |
| Claude Code | `~/.claude/CLAUDE.md`                | `~/.claude/commands/*.md`                                             | `~/.claude/skills/*/SKILL.md` | `mcpServers` in `~/.claude.json`             |
| Codex       | `~/.codex/AGENTS.md`                 | `~/.codex/prompts/*.md`                                               | `~/.codex/skills/*/SKILL.md`  | `[mcp_servers.*]` in `~/.codex/config.toml`  |
| Cursor      | `~/.cursor/rules/*.mdc`, `*.md`      | `~/.cursor/commands/*.md`                                             |                               | `mcpServers` in `~/.cursor/mcp.json`         |
| Gemini CLI  | `~/.gemini/GEMINI.md`                | `~/.gemini/commands/*.toml` (`prompt`)                                |                               | `mcpServers` in `~/.gemini/settings.json`    |
| OpenCode    | `~/.config/opencode/AGENTS.md`       | `~/.config/opencode/command/*.md`, `~/.config/opencode/commands/*.md` | `~/.config/opencode/skill/*`  | `mcp` in `~/.config/opencode/opencode.json`  |
| Copilot     | `~/.copilot/copilot-instructions.md` |                                                                       |                               | `mcpServers` in `~/.copilot/mcp-config.json` |

A file that is not there is skipped, so the list follows what is installed. Only your home folder is read (not
`CLAUDE_CONFIG_DIR` or `CODEX_HOME`).

Secrets:

- A rule, prompt or skill whose text looks like a secret is shown as `••••••` and marked skipped. It is never stored.
- An MCP entry keeps the **names** of its environment variables; the values are not read into the preview. A header is
  kept only as a `Bearer ${NAME}` reference; any other header is dropped, and the preview says so. A command or an
  address that carries a credential is skipped.

### Other orchestrators

None are offered yet: no other orchestrator left files on the machine this was built on, and no format was guessed. A
new tool is one file in `src/main/services/importers/` that exports an `Importer` and one line in `index.ts`.

## Privacy

Reading another tool's files, writing an archive and keeping a backup are listed on the
[privacy sheet](../reference/privacy.md) (“Other tools' files (import)” and “Export archive and import backups”).
Nothing here uses the network.
