<!-- Copied from AGENTS.md by scripts/knowledge.mjs. -->

# Skribly Agent

Skribly Agent is an Electron desktop app with a React renderer that runs the coding agents a developer already has (Claude Code, Codex, Cursor, Gemini and more) side by side.
It joins them to a tracker, git, skills, audits and MCP in one window. It is light, local first, needs no account and stays neutral between agents.
This file is the guide for everyone who changes the code, people and coding agents alike. The longer guide is `.docs/how-to/development.md`.

## Build and test

Node 26 (`.nvmrc`; with nvm: `nvm use`). No token, SSH key or other repository is needed: the shared libraries `@skribly/core` and `@skribly/ui` come as packed tarballs in `vendor/`.

- Install: `npm ci`, then `npm run setup` once (installs the git hooks of `.tools/hooks`).
- Dev: `npm run dev` opens the Electron window. In a plain browser the renderer runs on the demo data of `src/renderer/src/lib/mock.ts`.
- Test: `npm test` (Vitest, Node environment). Types: `npm run typecheck`. Lint: `npm run lint` (oxlint, warnings denied, per-file switches in `.oxlintrc.json`). Format: `npm run format`.
- Build: `npm run build` (output in `out/`). An unpacked Linux app: `npm run dist:linux -- --dir`.
- Everything before a pull request: `npm run check`. The tools in `.tools/` have `--help`.
- End-to-end: `npm run build`, then `npm run test:e2e`. It opens real windows (on Linux without a display: `xvfb-run -a npm run test:e2e`); CI runs it on macOS, Windows and Linux for every pull request.

## Folder map

- `src/main/` main process: `index.ts` window and tray, `ipc.ts` every IPC handler, `store.ts` JSON files in userData, `services/` one module per feature.
- `src/preload/` the bridge: `window.skribly.invoke` and `on`. `src/shared/` types and helpers compiled into both processes.
- `src/renderer/src/` React 19 UI: `views/` one file per screen, `components/`, `store/` zustand, `i18n/`, `lib/mock.ts` demo API.
- `resources/cli/skribly.mjs` the `skribly` command and MCP server. `test/` unit tests, `test/api/` the API tests of the tracker clients (requests, answers and errors of Skribly Tracker, Jira, Redmine, GitHub and GitLab), `test/e2e/` Playwright specs.
- `vendor/` packed tarballs of `@skribly/core` and `@skribly/ui`. `scripts/` icons, screenshots, recordings, i18n extractor, release notes. `build/` icons. `.github/` CI and release.
- `.docs/` `how-to/` and `reference/` pages, `adr/` decisions, `TODO.md` roadmap, screenshots and media. `.tools/` checks and git hooks with no dependencies. `.claude/agents/` roles for coding agents.

## Code rules

- English for code, names, comments, docs and commits. Every file starts with one header comment that says what it is for; there is no other comment (`node .tools/check-comments.mjs`).
- An IPC method lives in three places: the `Api` type in `src/shared/types.ts`, `src/main/ipc.ts` and the demo mock `src/renderer/src/lib/mock.ts`. A missing one fails the typecheck.
- Interface text is Polish in the code. The English text is in `src/renderer/src/i18n/en.json`, keyed by the Polish sentence; a test fails when an entry is missing or unused. `node scripts/i18n-extract.mjs` helps. Other languages live in `src/renderer/src/i18n/locales/`.
- `src/shared/` imports nothing from Node or Electron. `src/main/profile.ts` stays the first import of `src/main/index.ts`.
- `@lydell/node-pty` is a prebuilt native module, unpacked from the asar in `electron-builder.yml`. Add no module that needs a rebuild.
- Light is a rule: no new heavy dependency, no polling while the window or the view is hidden, nothing that needs a server.
- A new dependency needs a licence on the allowlist (`node .tools/check-licenses.mjs`); `THIRD_PARTY_NOTICES.md` is written by the build.
- Do not edit generated files: `build/icon*` (`npm run icons`), `.docs/screenshots` and `.docs/media` (`npm run screenshots`, `npm run recordings`), `.docs/TODO.md`, `.docs/reference/privacy.md` (`node scripts/privacy-doc.mjs`, from `src/shared/privacy.ts`), `THIRD_PARTY_NOTICES.md`, `resources/cli/knowledge/` (`node scripts/knowledge.mjs`), and the pointer files written from this file (`CLAUDE.md`, exactly `@AGENTS.md`, and `.github/copilot-instructions.md`).

## Accessibility

- Every change keeps the interface usable by keyboard alone, with a visible focus, a name for every control and enough contrast in every theme.
- The target is WCAG 2.2 AA. The end-to-end specs run axe on the main views in the light, dark, contrast and system themes; a new view joins them.
- Motion follows the system's reduced-motion setting, and no text is only an image.

## Safety

- Nothing irreversible without the person's confirmation: a push, a merge, a deleted worktree or branch, an overwritten file.
- Never write a secret to disk, with two exceptions named on purpose: the control API token in `~/.skribly/control.json` (owner only; the `skribly` command reads it), and `mcp-stash.json`, which can hold the environment values and headers of an MCP server that was switched off. Everything else goes through `safeStorage`; Extensions hold names of environment variables, not values.
- Secrets are never printed or logged. Test data builds token-shaped strings at run time, so no real-looking key sits in the tree.
- External commands go through `run()` from `env.ts` (no shell, a timeout); paths from a person or an archive are checked against the target folder.

## Commits and branches

- Conventional Commits in English (`feat:`, `fix:`, `docs:`, `test:`, `chore:` ...) with explicit paths, and no AI co-author or "Generated with" trailer; the commit-msg hook refuses one.
- Work lands on `develop` through short branches; `main` only receives merges of `develop`.
- Releases come only from a tag `v<version>` on `main` that equals the `package.json` version (`.docs/how-to/updates-and-releases.md`); the installers go to the GitHub Releases of this repository. Changes a person sees go into `CHANGELOG.md` under `Unreleased`.
- A pull request says what changed and how it was checked; `npm run check` passes before it is opened.
