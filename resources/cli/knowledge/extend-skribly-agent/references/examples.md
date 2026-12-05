# Worked examples

Step by step, from the guides of the repository.

## Adding an API method

From `.docs/how-to/development.md`.

1. Add the method to `Api` in `src/shared/types.ts` (with a comment if it isn't obvious).
2. Add a handler to `handlers` in `src/main/ipc.ts`; put the logic in `src/main/services/`.
3. Add the counterpart to `mockApi` in `src/renderer/src/lib/mock.ts`.
4. Call it from the interface via `api.<method>(…)`.

## Adding an agent

From `.docs/how-to/development.md`.

1. Add the ID to `AgentId` in `src/shared/types.ts`.
2. Add an entry to `AGENTS` in `src/main/services/agents.ts`:

   ```ts
   {
     id: 'nowy', name: 'Nowy Agent', vendor: 'Firma', command: 'nowy', color: '#123456', headless: true, json: false,
     install: 'npm install -g nowy-agent', docs: 'https://…',
     interactive: (p) => (p ? [p] : []),                    // startup arguments with the first message
     headlessArgs: (p, edits, session) => ['run', p, ...(edits ? ['--yes'] : [])]
   }
   ```

   Use `json: true` only if the agent writes a JSON event stream; then add handling for the format in `parseLine` in
   `headless.ts` and a test in `test/headless.test.ts`.

3. Fill in `AGENT_NAMES`, colors and avatar letters in `src/renderer/src/components/ui.tsx`, plus an entry in `mock.ts`.
4. Add screen patterns to `src/main/services/detect.ts`: rules `{ id, state: 'blocked' | 'working' | 'idle', region?,
n?, all?, any?, not? }`, where `region` is `bottom` (default, `n` non-empty lines from the bottom), `screen`,
   `cursor` or `title`. Write `blocked` rules carefully: a false alarm is worse than a late one. Also add
   `resumeArgs` if the agent can resume a session by ID.
5. If the agent has MCP servers or skills in its own format, consider `McpAgent` (`integrations.ts`) and `SkillTarget`.

## Adding a tracker

From `.docs/how-to/development.md`.

1. Add the kind to `TrackerKind` in `src/shared/types.ts`.
2. Create `src/main/services/trackers/<name>.ts`, which returns a `TrackerClient` with three methods: `whoami()` (user
   name, used for the connection test), `mine()` (open tasks assigned to me) and `get(key)` (a task with description
   and comments as a `Task`). Use `request` and `trimUrl` from `http.ts`: timeouts and readable 401/403/404 messages.
   The Skribly Tracker adapter (`trackers/skribly.ts`) is the exception: it uses the typed client of
   `@skribly/core/client` (`createTrackerClient`), hands it a `fetch` that goes through `netFetch('trackers', …)` and
   turns the typed answers into a `Task`; `test/api/trackers-skribly.test.ts` runs core's samples from
   `test/fixtures/core/` against it.
3. Register the factory in `factories` in `trackers/index.ts` (and the default URL in `saveAccount`, if it's fixed).
4. Add environment variables in `trackers/env.ts`.
5. In the interface, add an entry to `KINDS` in `src/renderer/src/views/Settings.tsx` (label, color, URL and token
   hints, token page URL) and to `KIND_LABEL` in `views/Tasks.tsx`.

## Adding an audit rule

From `.docs/how-to/development.md`.

- **Secret or code pattern**: add a `Rule` to `SECRET_RULES` or `CODE_RULES` in
  `src/main/services/audits/rules.ts`: `id`, `title`, `severity`, `re` (works on a single line), `fix` and
  optionally `files` (a pattern for paths). Add a positive and a negative test in `test/audit-rules.test.ts`.
- **Dependency ecosystem**: extend `parseLockfile` and add the file to `LOCKFILES` in `audits/security.ts`.
- **SEO**: add a field to `SeoData` and `COLLECT_SEO`, and the rule to `seoFindings` in `audits/seo.ts`; test it in
  `test/audit-seo.test.ts` on data alone.
- **WCAG**: rules come from axe-core; add a fix hint to `WCAG_FIX` in `audits/web.ts`.

## Languages and translation

From `.docs/how-to/languages.md`.

- Polish is written in the code; `en.json` maps each Polish text to English, and every file in
  `src/renderer/src/i18n/locales/` maps the same keys to its language. `node scripts/i18n-extract.mjs` lists Polish
  texts without an English entry.
- A new interface text needs its English entry in `en.json` and an entry in every shipped language file:
  `test/i18n-locales.test.ts` fails until each file has every key, with the same placeholders and full plural forms.
  Export the missing keys with the JSON template of each language, translate them (with the glossary), and add them.
- `plural(n, one, few, many)` from `src/renderer/src/lib/format.ts` takes the three Polish forms; the language
  files key its ICU message by those forms joined with `|`.
- Layout uses logical CSS properties (`margin-inline-start`, `inset-inline-end`, `text-align: start`) so right to
  left works; a physical `left` or `right` is only for geometry that follows the pointer.
- `node scripts/check-languages.mjs --shots <folder>` checks the select, live switching, the remembered choice, the
  system language and the right-to-left layout in the demo, and saves screenshots.
- `npm run build && npm run test:e2e -- languages` does the same in the built app: the choice survives a restart of
  the app, the native menu lists the installed languages, and `SKRIBLY_SHOTS=<folder>` saves screenshots.

## An addition in the Extensions tab

From `.docs/how-to/extensions.md`.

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
