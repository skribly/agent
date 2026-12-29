# Skills

Skills are short procedures for agents (working on a task, commit, review, audits, documentation…) from the
[agent-skills](https://github.com/skribly/agent-skills) repository. Skribly installs them with one click in each
agent's format and directory, adapts them to the project and generates a `.docs/` documentation skeleton.

← [Documentation index](../README.md)

## Where they come from

Skribly clones the skills repository into the data directory (`<data directory>/agent-skills`,
`git clone --depth 50`) and updates it with `git pull --ff-only`. The default URL is
`https://github.com/skribly/agent-skills.git`. You can set your own fork or a company repository in
**Settings → Skills repository** (HTTPS or SSH, anything `git clone` supports).

The skill catalog comes from `skills.json` in the repository (name, title, description, category, supported agents,
tags). Without a manifest, Skribly reads the `skills/<name>/SKILL.md` folders.

## Skills in agent-skills

| Skill            | Category | What it does                                                                                                                  |
| ---------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `task`           | workflow | runs a task from a tracker or a description: analysis, `SPEC.md`, branch after approval, `STATE.md`, tests, commit after "ok" |
| `commit`         | workflow | message following the project's convention, commit only after approval, no trailers and no push                               |
| `handoff`        | workflow | writing and reading `STATE.md`: handing work over to another agent or a new session                                           |
| `orchestrate`    | workflow | splits work into parts for parallel subagents                                                                                 |
| `estimate`       | workflow | estimate without changing code                                                                                                |
| `test-loop`      | quality  | only the tests affected by the change, fixes in a loop (max. 3 attempts)                                                      |
| `review`         | quality  | review of your own diff before committing                                                                                     |
| `debug`          | quality  | root cause first, then the smallest fix                                                                                       |
| `browser-check`  | quality  | Playwright: screenshot of the changed element and console errors                                                              |
| `project-docs`   | docs     | `.docs/` folder and a short `AGENTS.md` / `CLAUDE.md`                                                                         |
| `security-audit` | audit    | secrets, vulnerable dependencies, unsafe patterns                                                                             |
| `wcag-audit`     | audit    | WCAG 2.2 AA of the changed UI                                                                                                 |
| `seo-audit`      | audit    | meta, headings, canonical, robots, sitemap, JSON-LD                                                                           |
| `token-saver`    | meta     | rules for working with a small context                                                                                        |

The current list is in the **Skills** view (it depends on the repository version).

## Where a skill goes

Claude Code reads `.claude/skills`, while Codex, Cursor, Gemini, OpenCode, Windsurf and Copilot read the shared
`.agents/skills` folder, so for them the skill is written once. Some agents also get a short command.

| Agent       | Directory in the project                                                        | Invocation             |
| ----------- | ------------------------------------------------------------------------------- | ---------------------- |
| Claude Code | `.claude/skills/<name>/SKILL.md`                                                | `/task 123`            |
| Codex       | `.agents/skills/<name>/SKILL.md`                                                | `$task 123`            |
| Cursor      | `.agents/skills/` (older format: `.cursor/rules/<name>.mdc`)                    | `/task 123`            |
| Gemini CLI  | `.agents/skills/` + `.gemini/commands/<name>.toml`                              | `/task 123`            |
| OpenCode    | `.agents/skills/` + `.opencode/commands/<name>.md`                              | `/task 123`            |
| Windsurf    | `.agents/skills/` + `.windsurf/workflows/<name>.md`                             | `/task 123` or `@task` |
| Copilot     | `.agents/skills/` (older format: `.github/instructions/<name>.instructions.md`) | `/task 123`            |

A skill counts as installed when any of these paths exists. The files go into the project repository, so the whole
team has the same skills.

## Installing in a project

**How to do it:**

1. **Skills** (`⌘6`) → **Fetch the repository** (the first time) or **Sync**.
2. Select skills (☑ on the cards) or open one and click **Install**.
3. **Install selected** → choose agents (detected ones have a "detected" badge) → **Install in project**.
4. The dialog shows a log: what was written and where.

Under the hood, Skribly runs the repository's CLI (`cli/agent-skills.mjs install --target <agent> --scope project
--project <directory> --skills a,b --copy`) inside the app, through its headless mode (`<app> --skribly-cli
agent-skills ...`, the same entry as the `skribly` command), so you don't need a separate Node.js installation. When the CLI fails to write something or is missing, Skribly copies the
skill folder itself (to `.claude/skills/` for Claude, to `.agents/skills/` for the others).

A skill card shows its content, badges for the agents it's installed for, and the **Show files** and **GitHub**
buttons.

**From an agent session.** When you run Claude Code, Codex, Cursor, Gemini CLI, OpenCode or Copilot in a project
whose skills are on (in **Skills in this project**) but not yet in that agent's folder, the session bar shows a
**Project skills** button with their number. It lists them and installs them for that agent only when you press
**Install for <agent>**, with the same install as above; the agent sees them in its next session. Nothing is
installed on its own, and the button is gone when nothing is missing.

## Skills in this project

With a project open, the top of the **Skills** view shows **Skills in this project**: every skill of the repository
with its stacks (or "general"), a short description, its token cost (the run estimate of `skills.json`, the budget in
the tooltip) and whether it is on for this project. The data comes only from the agent-skills CLI and its files, never
from a format of the Agent's own:

| What you see or press         | What runs                                                          | Same result without the Agent                                        |
| ----------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------- |
| the list, the state per skill | `agent-skills project list --project <dir> --json` + `skills.json` | `agent-skills project list`                                          |
| the problems with their fixes | `agent-skills doctor --project <dir> --json`                       | `agent-skills doctor`                                                |
| **Install or update**         | `agent-skills init --project <dir> --json`                         | `agent-skills init`                                                  |
| **Enable** / **Disable**      | `agent-skills project enable\|disable <skill> --project <dir>`     | the same command; the switch is kept in `.skribly/agent-skills.json` |
| **Train for this project**    | a shell pane `node <cli> init --project <dir>` and an agent pane   | `agent-skills init`, then `/train-skills` in your agent              |

**Train for this project** uses the default agent (its name is on the button). The agent pane is told to run `init`
once more (a second run changes nothing), then to follow the `train-skills` skill: confirm the profile, run the checks
once and propose lessons and project skills, each only after your OK. The shell pane needs `node` on the PATH; the list
and the buttons do not, because the CLI runs in a worker of the app.

The CLI is the synced repository's own `cli/agent-skills.mjs`, run with an argument array and no shell. A repository
without it shows the catalog with a note to sync. The audit report of a skill next to the diff in the review view is
not built yet: agent-skills has no findings file to read (see `.docs/TODO.md`, local tasks).

## The project profile

Skribly no longer has an agent rewrite the installed skills. `agent-skills init` (the install button of the project
panel) writes the project profile to `.skribly/project.json`: stack, package manager, the commands to install, build,
test, lint and format, the base branch and the commit conventions. **Project profile** in the Skills view shows what the
Agent reads from it and from the workflow file, which is `.skribly/workflow.md` when it exists and `.tasks/workflow.md`
otherwise.

When a task starts, its `TASK.md` gets the section **Profil projektu (.skribly/project.json)** with these commands and
conventions and the text of the workflow file (up to 8,000 characters), for every agent. The project's `AGENTS.md` is
copied into `TASK.md` only for an agent that does not read it itself. The files come from the repository, so they are
read as data: a link or a file outside the project is skipped, only the known fields of the profile are kept and each
value is one line. Nothing is written to the skill files or under `.tasks/`.

## Generate .docs

**Generate .docs** works in two steps:

1. **Without a model.** Skribly scans the repository and writes to `.docs/`:

   | File              | Contents                                                                      |
   | ----------------- | ----------------------------------------------------------------------------- |
   | `README.md`       | list of files and the last 15 commits                                         |
   | `ARCHITECTURE.md` | file count, languages, root directory, placeholders for modules and data flow |
   | `COMMANDS.md`     | scripts from `package.json`, `composer.json` and targets from `Makefile`      |
   | `DEPENDENCIES.md` | dependencies with versions                                                    |
   | `DECISIONS.md`    | empty decision template (created only once)                                   |

   The files carry a `<!-- skribly:auto … -->` marker. A file without the marker (edited by hand) is not overwritten.

2. **With an agent.** An agent terminal starts and fills in the architecture, command descriptions and dependencies,
   and at the end proposes a short `AGENTS.md` pointing to `.docs/`, which it doesn't save without your approval.
   When the project has the `project-docs` skill and the agent is Claude, the prompt is simply `/project-docs`.

## The "skribly" skill

A separate skill that teaches Claude Code and Codex to delegate work to other agents via the [CLI and MCP](../reference/cli-and-mcp.md)
is installed in **Settings → Sessions & control → "skribly" skill for agents**. It goes to
`.claude/skills/skribly/SKILL.md` and `.agents/skills/skribly/SKILL.md`.

## Tasks and the task skill

When the project has the `task` skill, **Start with an agent** sends Claude `/task <KEY>` and Codex `$task <KEY>`
instead of a long prompt. The skill fetches the task itself and runs the work in `.tasks/<id>/`. See
[Tasks and trackers](tasks-and-trackers.md#start-with-an-agent).
