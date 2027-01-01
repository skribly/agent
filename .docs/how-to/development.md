# Development

How to run Skribly from source, test it, take screenshots and recordings in demo mode, and add agents, trackers and
audit rules. At the end there is the code style: one English header comment per file, commits in English without AI
trailers.

← [Documentation index](../README.md)

## Environment

| Requirement | Version                                                                               |
| ----------- | ------------------------------------------------------------------------------------- |
| Node.js     | 26 (`.nvmrc`)                                                                         |
| npm         | bundled with Node.js                                                                  |
| git         | any modern version                                                                    |
| Python 3    | only for `npm run icons` and `npm run recordings` (with Pillow: `pip install pillow`) |
| build tools | usually not needed; `@lydell/node-pty` ships prebuilt binaries                        |

```bash
git clone https://github.com/skribly/agent.git
cd agent
npm ci
npm run check
npm run dev
```

No token, SSH key or access to another repository is needed: every dependency comes from the public npm registry,
and the two shared Skribly libraries come as tarballs in `vendor/` (see below). `npm run check` runs types, lint,
formatting, the unit tests, the build and the repository checks; `npm run dist:linux -- --dir` builds an unpacked
Linux app in `release/linux-unpacked/` (on macOS `npm run dist:mac -- --dir`, on Windows `npm run dist:win -- --dir`).

## Scripts

| Script                                                  | What it does                                                                                                                  |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                           | electron-vite in development mode with interface hot reload                                                                   |
| `npm run build`                                         | builds the main process, preload and interface into `out/`                                                                    |
| `npm run preview`                                       | runs the built version                                                                                                        |
| `npm run typecheck`                                     | `tsc` for the main process (`tsconfig.node.json`) and the interface (`tsconfig.web.json`)                                     |
| `npm run lint`                                          | oxlint with the shared Skribly preset, warnings denied (`.oxlintrc.json`)                                                     |
| `npm test`                                              | Vitest (`test/**/*.test.ts`, Node environment)                                                                                |
| `npm run dist` / `dist:mac` / `dist:win` / `dist:linux` | build + electron-builder into `release/`                                                                                      |
| `npm run screenshots`                                   | README screenshots from demo mode (`scripts/screenshots.mjs`)                                                                 |
| `npm run recordings`                                    | GIF recordings from demo mode (`scripts/recordings.mjs`)                                                                      |
| `npm run icons`                                         | icons from `scripts/icons.py`                                                                                                 |
| `npm run measure`                                       | the light-app budgets on the built app, five cold starts (`--first-start`, `--own-shell`; [Budgets](../reference/budgets.md)) |

Import aliases: `@shared` → `src/shared`, `@` → `src/renderer/src`.

## The kit's controls and Tailwind

The renderer's base controls (buttons, fields, selects, switches, checkboxes, dialogs, menus, popovers, tooltips,
toasts, segmented switchers) come from `@skribly/ui`, whose React parts are styled with Tailwind 4 utilities.
`src/renderer/src/styles/kit.css` compiles them at build time with `@tailwindcss/vite` (in `electron.vite.config.ts`
and in the demo server of `scripts/demo.mjs`): Tailwind's theme and utilities without preflight, the kit's tokens,
their Tailwind mapping, page defaults and plain `.sk-*` classes, and an `@source` that names only the kit groups the
Agent imports. The result is part of the renderer's own CSS file, so the Content-Security-Policy needs nothing new.
When the Agent imports a new kit group (for example `@skribly/ui/data`), add it to that `@source` line, or its classes
are missing. The Agent's own code writes no Tailwind classes: `app.css` styles the app, its element defaults sit in
the base layer so the kit wins over them, and its unlayered rules win where an app class sets something on purpose.
The root has `data-density="compact"`, the kit's desktop sizes. In the demo server, the first view that imports a kit
group the dev server has not optimised yet can log "Invalid hook call" once while Vite reloads its dependencies; the
build is not affected.

## The vendored libraries

The app uses two shared Skribly libraries, `@skribly/core` (contracts, the typed Tracker client, the Prettier and oxlint
presets) and `@skribly/ui` (the kit's controls and tokens). Until they are published to the npm registry, they are
committed as built, MIT-licensed tarballs in `vendor/` (today core 0.3.0 and ui 0.3.0, packed from the develop branch of core at `86ac32e` and the `v0.3.0` tag of ui at `a1860d4`), and `package.json` installs
them with `file:vendor/<tarball>` entries whose integrity is pinned in `package-lock.json`. A clean clone, `npm ci`
and CI therefore need nothing outside this repository, and `vendor/` is never rebuilt to build, test or package the
app.

Both are `devDependencies`: electron-vite bundles them into `out/main` and `out/renderer`, and electron-builder
ships no copy of them. The shared Prettier config (`"prettier": "@skribly/core/prettier"`) and the oxlint preset
(`.oxlintrc.json` extends `./node_modules/@skribly/core/oxlint/react.json`) come from core.

A new version of a library arrives as a pull request from the maintainers that replaces the tarball and updates
`package.json` and `package-lock.json` together. Each tarball holds only what the app uses: the maintainers pack it for a
public repository, which drops the library's sources, source maps, header comments and README text, keeps the core
files the app reaches (the contracts, the Tracker client and the two presets) and gives both packages the app's
`LICENSE`. To try a change of your own against a library, open an issue first.

## Tests

Tests live in `test/` and cover logic that can be checked without windows: `commit.test.ts` (history styles, type,
scope, trailers), `audit-rules.test.ts` (secret and code rules, lockfiles), `audit-seo.test.ts` (SEO rules on data),
`headless.test.ts` (parsing agent streams), `themes.test.ts` (themes and contrast). The `electron` module is
replaced by `test/helpers/electron.ts`.

Rule: keep logic in pure functions (like `seoFindings`, separated from `COLLECT_SEO`) and side effects at the edges,
so it can be tested without Electron.

### End-to-end checks

`test/e2e/` holds Playwright checks that start the built app (`out/main/index.js`) on a temporary data folder, so no browser
is downloaded and your own profile is never read. Build first, then run:

```
npm run build
npm run test:e2e -- views
```

`views.spec.ts` opens seven views (home, workspaces, code, pipelines, usage, extensions, settings) in each of four themes
(light, dark, contrast, system), runs the axe-core WCAG 2.0, 2.1 and 2.2 A and AA rules on each and saves a screenshot to
`.docs/screenshots/u1/<view>-<theme>.png`. The third-party canvases `.xterm`, `.monaco-editor` and `.react-flow` are the only
parts left out of the scan. The run takes a few minutes.

`responsive.spec.ts` resizes the window through 1920, 1440, 1280, 1024, 900, 768 and 640 px wide (heights 900 and 600, plus
the 640 by 480 minimum) with a demo project, the dock and an agent pane open. At each size it asserts no sideways scroll of
the document, nothing outside the viewport that no scrolling box holds, no squeezed text, and the view bar as a rail from
900 px and as a drawer below. `RESPONSIVE_REPORT=<file>` writes the offenders to a file without failing;
`RESPONSIVE_SHOTS=1` saves screenshots of every view at 1440, 1024 and 640 px in light and dark to
`.docs/screenshots/responsive/`.

### Responsive rules

The shell breakpoints are 900 px (rail or drawer, dock beside or under the view) and 700 px (search as an icon). A view
decides by the width of its own area, not of the window: `App.tsx` marks `<main>` with `data-lt1000`, `data-lt760` and
`data-lt560`, and the view CSS in `app.css` keys on those. The window minimum and the remembered bounds are in
`src/main/window-state.ts`; the bounds are kept in `window-state.json` in the data folder.

A collection of cards (the Home statistics, the resource summary, the Claude links of the design tab, the authors) is a `CardGrid`
(`src/renderer/src/components/CardGrid.tsx`). From 48rem up it is the grid the caller names (`cols-2` to `cols-5`); below
48rem, the kit's breakpoint, it is the kit's `SwipeRow`: one card at a time as a named region with its position and
previous and next buttons. `useNarrow` (`src/renderer/src/lib/narrow.ts`) reads the same media query; the theme cards use
it too. Long lists (the plugin and skill catalogs) stay a column of cards, since one card at a time would hide the list.
`card-swipe.spec.ts` and `themes.spec.ts` swipe the rows at 390 px.

## Demo mode

The interface opened in a regular browser (without `window.skribly`) uses `src/renderer/src/lib/mock.ts`: a fake main
process with projects, agent terminals, tasks, git history, audits and pipelines. Nothing leaves the browser tab.
Demo settings and layout are kept in `localStorage` (`skribly.demo.*`). The status bar shows "demo".

You run it by starting the interface's Vite server without Electron. `scripts/demo.mjs` does exactly that
(`startDemo(port)`, root `src/renderer`, aliases as above) and is shared by the screenshot and recording scripts.

The people, tracker project names and labels of the demo come from the shared demo cast of every Skribly app, so the
Agent's screenshots show the same invented people and projects as the Tracker's and Skribly ID's.
`src/renderer/src/lib/demo-cast.json` is a copy of core's `src/server/seed/cast.ts`, and `mock-cast.ts` reads it. The
Agent does not import core's seed entry: its vendored core is pruned to what the Agent uses, and that entry brings the
database layer of the server apps. After the cast changes in core, run `node scripts/demo-cast.mjs` (core from
`--core <dir>`, `$SKRIBLY_CORE` or `../skriblyCore`) and `npx prettier --write src/renderer/src/lib/demo-cast.json`;
`test/demo-cast.test.ts` compares the copy with core whenever a core checkout is found, and checks that tasks,
comments, commits, issues and labels of the demo name only cast people, projects and labels.

A new `Api` method also needs an implementation in `mockApi`, otherwise demo mode throws an error when it's called.

## Screenshots and recordings

```bash
npx playwright install chromium   # once
npm run screenshots
npm run recordings
```

`scripts/screenshots.mjs` starts the demo Vite server on port 5199, opens the interface in Chromium (1480×920, scale
2, dark theme) and saves into `.docs/screenshots/`: `tour`, `dashboard`, `usage-board`, `agents`, `inbox`,
`herdr`, `tasks`, `code-changes`, `code-review`, `code-review-send`, `code-history`, `pipelines`, `skills`, `audits`,
`plugins`, `mcp`, `extensions`, `claude-design`, `browser`, `themes`, `settings`, `privacy`, `dashboard-light`,
`session-history`, `worktrees`, `resources`, `plan` and `documents` (`.jpg`). Each file is kept under
400 KB: a larger one is saved again at a lower JPEG quality. It takes every picture twice, first with the interface in
English and then in Polish; a Polish file has the ending `-pl` (`tour-pl.jpg`). `SKRIBLY_DEMO_LANG=en` or `pl` takes one
language only. A line that starts with `!` names a control the script did not find: the picture after it shows another
state than it should, so look at it before you commit.

The mock can also show states the default demo does not: add `?demo=` with one or more comma-separated flags to the
demo address. `long` gives a session a long name; `left` lets the last activity of every session be four days ago; `herdr-missing`, `herdr-stopped`, `herdr-empty` and `herdr-error`
change what the Herdr panel reads; `extensions-issues` marks two team additions as changed and two entries as
ignored, `extensions-refused` refuses the team folder and `extensions-empty` shows no additions; `board-empty` and
`board-error` give the usage board no records or a read error; `worktrees-empty`, `worktrees-error` and
`worktrees-slow` show the Worktrees view with no tree, with a read error and while it loads; `resources-empty`,
`resources-error`, `resources-low` and `resources-windows` show the Resources view with no pane, a failed read, short
free memory and no processor numbers; `work-empty`, `work-error` and `work-large` show the Agent work view with no
session, a failed read and a day too large to read whole; `plan-empty`, `plan-error`,
`docs-empty` and `docs-error` give the Plan and Documents views no files or a failed read.

`scripts/recordings.mjs` uses the same demo server (`scripts/demo.mjs`, HMR off so edits in `src/` don't reload the
page mid-recording) and plays short scenarios: `agents`, `tour`, `tasks`, `code` and `day-night`
(`npm run recordings -- tasks code` records only those). Frames come from the Chrome DevTools Protocol screencast
(lossless PNG, only when the picture changes) rather than `recordVideo`, whose VP8 compression noise makes every GIF
frame different and the files several times larger. `scripts/gif.py` (Pillow) turns them into GIFs in `.docs/media/`:
at most 12 fps, 1200 px wide, one shared palette, variable frame durations; if a GIF is over 6 MB it is rebuilt with
fewer colors and frames. A drawn cursor with click ripples is injected, since the screencast doesn't show the mouse.

## The self-knowledge pack

`resources/cli/knowledge/` holds a generated description of how the Agent works and how it is extended, for coding
agents: the skill `extend-skribly-agent` (`SKILL.md` and `references/`), `llms.txt` and `pack.json`. It is never edited
by hand. `node scripts/knowledge.mjs` writes it from `AGENTS.md`, the reference pages, the header comment of every
source file, the "Adding ..." sections of this guide and of the language guide, and the list of extension points in the
script; `npm run build` runs it, `node scripts/knowledge.mjs --check` fails when it is out of date, and
`test/knowledge.test.ts` fails when an extension point names a missing file, a kind of addition or an MCP tool is not in
the pack, or the committed pack differs from what the script writes. electron-builder ships it with the `skribly`
command, and `skribly mcp` serves its files as resources ([CLI and MCP](../reference/cli-and-mcp.md)). After changing a
header, a reference page or one of these sections, run `node scripts/knowledge.mjs` and commit the result.

## Adding an API method

1. Add the method to `Api` in `src/shared/types.ts` (with a comment if it isn't obvious).
2. Add a handler to `handlers` in `src/main/ipc.ts`; put the logic in `src/main/services/`.
3. Add the counterpart to `mockApi` in `src/renderer/src/lib/mock.ts`.
4. Call it from the interface via `api.<method>(…)`.

## Adding an agent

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

- **Secret or code pattern**: add a `Rule` to `SECRET_RULES` or `CODE_RULES` in
  `src/main/services/audits/rules.ts`: `id`, `title`, `severity`, `re` (works on a single line), `fix` and
  optionally `files` (a pattern for paths). Add a positive and a negative test in `test/audit-rules.test.ts`.
- **Dependency ecosystem**: extend `parseLockfile` and add the file to `LOCKFILES` in `audits/security.ts`.
- **SEO**: add a field to `SeoData` and `COLLECT_SEO`, and the rule to `seoFindings` in `audits/seo.ts`; test it in
  `test/audit-seo.test.ts` on data alone.
- **WCAG**: rules come from axe-core; add a fix hint to `WCAG_FIX` in `audits/web.ts`.

## Code style

- **One header comment per file.** Every source file starts with one English block comment that says what the file is
  for, and there is no other comment (`node .tools/check-comments.mjs`). Interface strings are Polish in the code and
  translated: English in `src/renderer/src/i18n/en.json`, the other languages in `src/renderer/src/i18n/locales/`.
- **Translations cannot be lost silently.** `en.json` is keyed by the Polish sentence, so `test/i18n-coverage.test.ts` fails
  when a Polish interface string has no entry, and when an entry is no longer used. Main process texts go through
  `mt('Polish text')` from `src/main/services/ui-language.ts` (tray, menus, notifications, dialog titles). Known gaps
  are in `test/i18n-allowlist.json`, a counted list that may only shrink. `node scripts/i18n-extract.mjs --stats` shows the numbers.
- **Actionable errors**: what happened and what to do ("Missing API key for … Fill it in under Settings → Task
  trackers.").
- **Commits in English**, in Conventional Commits style as in the repository history (`feat: …`, `fix: …`,
  `docs: …`), **without `Co-Authored-By` and "Generated with …" trailers**. The hook from **Code & git → Hook
  without AI trailers** enforces this for agent commits too.
- External commands only via `run()` from `env.ts` (no shell, with a timeout).
- JSON writes via `writeJson` (temporary file + `rename`).
- Paths from the user and from archives are always checked against the target directory.
