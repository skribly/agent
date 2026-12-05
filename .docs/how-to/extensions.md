# Extensions

The **Extensions** tab (in **Plugins & MCP**) is where you add your own things to an agent or to a technology: prompts,
rules, skills, MCP servers and shell commands. You pick a scope, add what you need, and switch each addition on or off
per project. Everything is a plain file, nothing runs by itself, and no secret is ever stored.

← [Documentation index](../README.md)

![The Extensions tab with a prompt, a team rule and a team skill switched on for a project](../screenshots/extensions.jpg)

## Scope

The list at the top, **Show for**, chooses what you are looking at and what a new addition is for:

| Scope                     | Meaning                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| All agents / all projects | Applies whatever the agent and whatever the project is. Shown under every other scope too, marked "from a broader scope". |
| An agent                  | One of the agents the app knows (the same list as the Agents view: the thirteen built in, plus your own commands).        |
| A technology              | A technology found in the open project, read from its manifest files (see below), or one an addition already names.       |

### Technology detection

Detection reads files at the root of the open project and never runs anything:

| Technology                                                                                                     | Found from                                                                                                 |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Node.js, React, Next.js, Vue, Nuxt, Svelte, Angular, Express, NestJS, Vite, Electron, Tailwind CSS, TypeScript | `package.json` (dependencies, dev, peer and optional) and `tsconfig.json`                                  |
| PHP, Laravel, Symfony, WordPress                                                                               | `composer.json`, `artisan`, `wp-config.php`                                                                |
| Python, Django, Flask, FastAPI, pytest                                                                         | `pyproject.toml` (PEP 621 lists and poetry tables), `requirements.txt`, `setup.py`, `Pipfile`, `manage.py` |
| Go, Rust                                                                                                       | `go.mod`, `Cargo.toml`                                                                                     |
| Ruby, Rails                                                                                                    | `Gemfile`                                                                                                  |
| Java, Spring                                                                                                   | `pom.xml`, `build.gradle`                                                                                  |
| .NET                                                                                                           | `*.csproj`, `*.fsproj`, `*.sln`                                                                            |
| Docker                                                                                                         | `Dockerfile`, `docker-compose.yml`, `compose.yaml`                                                         |

The tab shows each technology with the file and entry that proved it, for example `package.json: react`.

## Kinds of addition

| Kind       | What it is                                                              | What it does                                                                                                                                                                                                                                                                                |
| ---------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prompt     | Reusable text.                                                          | **Send** puts it into an agent pane with one click. The pane is chosen at the top of the list.                                                                                                                                                                                              |
| Rule       | Text for the agent's instructions.                                      | Added to `TASK.md` (section "Dodatkowe zasady") when you start a task from the app, for the agent that starts it.                                                                                                                                                                           |
| Skill      | A folder with a `SKILL.md`, imported from disk.                         | Switching it on for a project copies it into the agent's skills folder there: `.claude/skills/<name>` for Claude Code, `.agents/skills/<name>` for the other agents, both for a broad scope. Switching it off removes only that copy. A folder Skribly did not create is never overwritten. |
| MCP server | A server entry: stdio command and arguments, or an http or sse address. | **Write to the agent** adds it to the configuration of the agents you tick, through the same code as **MCP servers**.                                                                                                                                                                       |
| Command    | A shell command, kept as text.                                          | **Run** shows the full command in a confirmation and, after a click, types it into a new terminal in the project.                                                                                                                                                                           |

**Hooks are not part of this version.**

Nothing an addition brings runs by itself. A prompt is sent only by your click; a command runs only after you confirm the
exact text shown (and the app refuses to run it if the stored text changed since it was shown); an MCP entry is written
only after a confirmation; rules are text, not code. The one thing that happens on a switch is a skill being copied into
a project.

### MCP entries and secrets

An MCP entry never holds a token. It names the environment variable the server reads:

- for a stdio server, **environment variables** is a list of names; each is written as `${NAME}`, which the agent expands
  when it starts the server (for Codex, as `env_vars = ["NAME"]`);
- for a remote server, **Bearer token variable** is one name, written as `Authorization: Bearer ${NAME}` (for Codex,
  `bearer_token_env_var`).

The safe defaults of the app apply: the entry has no auto-approve setting, so the agent asks before using a tool as it
always does; the default write scope is the open project only (the user-wide configuration is a separate choice); Codex
reads only the user configuration, so for it the entry always goes there.

## Where additions are kept

| Source | Where                                                             | Notes                                                                                                                                   |
| ------ | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Yours  | `<data directory>/extensions/`: `index.json` and `skills/<id>/`   | The data directory is shown in **Settings** and at the bottom of the tab.                                                               |
| Team   | `<project>/.skribly/extensions/`: `index.json` and `skills/<id>/` | Shown with a "team" badge. When the folder cannot be written, the addition is "read-only": you can switch it on, not edit or remove it. |

Each addition records its kind, scope, name, where it came from (created here, imported from a file, a skill folder, or
added by the team) and when it was added. Edited additions also record the time of the change.

The per-project switches are always kept on your side (in your `index.json`), never in the repository. Everything is off
until you switch it on for a project, so a repository you clone cannot hand instructions to an agent by itself. A new
addition has a checkbox to switch it on for the open project right away.

A switch is bound to the content you switched on: a SHA-256 of the kind, scope, name, description, text and MCP entry,
and for a skill the path and hash of every file. If that content changes in any way other than an edit in the app (a
`git pull`, a hand edit of `index.json`), the addition counts as off everywhere: its rules are not added to `TASK.md`,
its command does not run and its MCP entry is not written. The tab marks it "changed since you switched it on"; read it
and switch it on again. An edit you save in the app keeps the switch. A skill already copied into a project keeps the
copy you approved; the tab says the stored skill is newer, and switching it on again replaces the copy.

To share a team addition, save it with **Where to store it → Team**, then commit `.skribly/extensions/`. If your
repository ignores `.skribly/` (Skribly adds that to the local git exclude when it creates task files), use
`git add -f .skribly/extensions`.

Secrets are refused: text, an MCP entry or a skill file that looks like it holds a key, a token or a password is not
stored, and the error says so without repeating the value. The check recognises private keys, common API key and token
formats, `Bearer` tokens, credentials and tokens in URLs, and `name = value` pairs whose name says token, secret,
password or key. A reference such as `$GITHUB_TOKEN` or `${DB_PASSWORD}` is fine.

## What the store refuses and why

The team folder comes from the repository, so other people write it. The store treats every byte of it as hostile,
and checks your own folder the same way.

| Refused                                                                                                                                                                                                                         | Why                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An index entry whose id is not one the store makes (`u-` for yours, `t-` for the team's, then up to 32 letters and digits)                                                                                                      | The id names the skill folder. An id such as `../../..` would otherwise make a removal delete the project folder, or a copy read files from outside the store. |
| An index entry that would not pass the checks of a new addition (kind, scope, name, text, MCP entry, secrets)                                                                                                                   | A hand-edited or pulled `index.json` cannot bring in an entry the editor would have refused.                                                                   |
| A switch entry with an unknown id, project or hash                                                                                                                                                                              | The same rule for the switch map in your own `index.json`.                                                                                                     |
| A symbolic link anywhere on the way: `.skribly`, `.skribly/extensions`, `index.json`, `skills`, `skills/<id>` or a file inside, and in the project `.claude`, `.claude/skills`, `.agents`, `.agents/skills` or the skill folder | A link would let a read, a copy or a removal reach outside the folder. A team folder with a link in it is treated as absent.                                   |
| A team skill whose files break the limits of an imported folder or look like they hold a secret                                                                                                                                 | It is refused when it is switched on (copied into the project) and when it is exported.                                                                        |
| A copied skill folder in the project whose `.skribly-extension` marker is not a regular file                                                                                                                                    | The marker is what lets the app replace or remove its own copy and nothing else.                                                                               |
| An import file or a skill folder that the file dialog did not return                                                                                                                                                            | The path is kept in the main process; the interface cannot hand in another one.                                                                                |

An `index.json` that cannot be parsed (a git conflict left in it, for example) or whose `items` is not a list is never overwritten: a team folder with such an index is skipped and read-only, and saving into your own index is refused until you fix the file. Ignored entries are not used and are not deleted (a second entry with the same id included): they stay in the file as they are, and the tab says in one line how
many entries were ignored. The index is written to a new temporary file and renamed into place, never through a link.

## Cost estimate and check

Each rule, prompt and skill shows roughly how many tokens it adds, and with a project selected the tab sums the additions that are switched on, because those are what every task carries. The number is an estimate: the characters of the text (for a skill, of `SKILL.md`) divided by four, rounded up. MCP entries and commands show none.

The shield button on each addition runs a check and shows the result without changing anything. It repeats the checks of saving (name, description, scope, limits, the refusal of secrets, a well formed command or http(s) address for an MCP entry) and for a skill also checks that `SKILL.md` exists with a name and a description in its header, the file limits and the secret refusal on the stored files. It never starts an MCP server and never runs a command.

## Export and import

- **Export** (top right, or the download icon on one addition) writes one JSON bundle. It holds the text, the MCP entries
  and the files of each skill; it never holds your per-project switches.
- **Import** reads a bundle and first shows what it will add: name, kind, scope, and which ones already exist (they are
  skipped). Nothing is added until you confirm. Imported additions land in your own additions, all switched off. A bundle
  with a secret anywhere, with a skill path that leaves its folder, or in another format is refused whole.

## Limits

A skill folder may hold up to 200 files, 512 KB each and 2 MB in all; links are skipped and `.git` and `node_modules` are
not copied. A stored skill (yours or the team's) is held to the same limits when it is copied or exported, and a link
inside it is refused. A text is up to 20,000 characters, a command up to 2,000. A bundle is read up to 10 MB.
