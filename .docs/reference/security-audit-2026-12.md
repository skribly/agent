# Security audit, December 2026

An independent review of the security-sensitive parts of Skribly Agent on `develop` at `97dfeff7` (2026-12-11), the
code of releases 1.1.0 and 1.2.0 plus what `develop` has added since. The reviewer built none of it. It covers the work
that made the Agent safe to ship (secrets on the asynchronous `safeStorage` API, the `skribly` command without
run-as-node, the Electron fuses, `skribly mcp` read-only by default with a confirmation for every write, releases from
tags only, the Electron security checklist) and the newer surfaces that face a network or another program: the remote
view and the guest share, the control API, the updater and the window snapshot.

Nothing here opened an app window: the checks are unit tests, the type check, the linter, the build, an unpacked macOS
build read with `@electron/fuses`, and the logs of the release runs on GitHub. What needs a window or a second device
is listed at the end.

Severity: **medium** means a person's data or machine is reachable through a path the app offers in good faith;
**low** means defence in depth, or a weakness that needs a planted file and a click; **note** means correct today but
worth a line.

## Checks run

| Check                                                                                              | Result                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci && npm run check` (type check, lint, format, unit tests, build, the `.tools` checks)       | passes before the fixes (2,550 tests) and after them (see the fix commit)                                                                                                                             |
| `grep -rnE "safeStorage\.(encryptString\|decryptString\|isEncryptionAvailable)\(" src`             | nothing: no synchronous call is left                                                                                                                                                                  |
| `npm ls electron`                                                                                  | `electron@45.6.1`                                                                                                                                                                                     |
| `npm run dist:mac -- --dir --arm64`, then `npx @electron/fuses read --app release/mac-arm64/*.app` | `RunAsNode`, `EnableNodeOptionsEnvironmentVariable` and `EnableNodeCliInspectArguments` disabled; `EnableCookieEncryption`, `EnableEmbeddedAsarIntegrityValidation` and `OnlyLoadAppFromAsar` enabled |
| `actionlint .github/workflows/*.yml`, `zizmor --offline .github/workflows`                         | actionlint clean; zizmor found one high, the unpinned Fedora image (finding 5), and after the fix only one low help note (the self-repository syntax of a reusable workflow)                          |
| `gh run list -R skribly/agent -w Release`                                                          | four runs, every one started by a pushed tag (`v1.1.0-beta.1` to `v1.2.0`); none by a push to `main`                                                                                                  |
| The log of the `v1.2.0` release run                                                                | on Windows, macOS and Linux: `ok --self-test-secrets` and `ok skribly mcp through the shim: 17 tools` (the 17 read tools; no write tool without `--allow-writes`)                                     |
| `gh release view v1.2.0 -R skribly/agent`                                                          | installers for the three systems, `latest.yml`, `latest-mac.yml`, `latest-linux.yml` and `SHA256SUMS.txt`                                                                                             |
| `.docs/reference/electron-checklist.md`                                                            | every one of the 20 items has a state: 8 hold, 10 fixed, 2 open with their reason (`allowpopups` for sign-in popups, the `file:` page)                                                                |

## The acceptance list, line by line

| Line                                                                                                                                                 | State   | Shown by                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Secrets round-trip on macOS, Windows and Linux on the async API; no synchronous `safeStorage` call left                                              | pass    | the `v1.2.0` release log (`ok --self-test-secrets` on all three); the `grep` above prints nothing; `test/secrets.test.ts`                                                                                                                                        |
| Electron 45.x with the fuses on; `skribly` and `skribly mcp` work on all three systems; every checklist line has a state                             | pass    | `npm ls electron`, the fuses read above, the release log (`17 tools` through the shim on all three), `electron-checklist.md`                                                                                                                                     |
| A push to `main` builds nothing; a tag builds and publishes the installers, the feeds and `SHA256SUMS.txt`; the installed app updates with no token  | partial | `release.yml` runs on `v*` tags and `workflow_dispatch` only; the four Release runs were tag pushes; the `v1.2.0` assets; `test/updater.test.ts` (public feed, no token). Not seen: an installed app updating itself                                             |
| The Skribly tracker adapter runs on `@skribly/core/client` and passes core's fixtures                                                                | pass    | `test/trackers-skribly.test.ts`; the adapter imports `createTrackerClient` and maps the typed `Issue` (its `updated_at` is the contract's own snake-case field, not a hand-written map of raw JSON)                                                              |
| An MCP client sees only the read tools by default; a write with `--allow-writes` asks first                                                          | pass    | `test/mcp-client.test.ts` (an SDK client over stdio), `test/mcp-tools.test.ts`, the release log. The dialog itself is not seen                                                                                                                                   |
| The commit box proposes an English Conventional Commit with no AI trailer from the same context as the MCP tools                                     | pass    | `test/commit-context.test.ts`. Editing and confirming in the box is not seen                                                                                                                                                                                     |
| The renderer uses the kit's tokens, four themes, the accessibility switches, the logo and controls; axe 0 in every view and theme; screenshots saved | partial | `test/theme-migration.test.ts`, `test/accessibility-map.test.ts`, 32 images in `.docs/screenshots/u1/`. The axe run is end-to-end and was not run                                                                                                                |
| The first-run tour covers the new parts in both languages and passes its keyboard test                                                               | not run | `test/e2e/tour.spec.ts` exists; it opens a window                                                                                                                                                                                                                |
| The light-app budgets are measured and written down with the date                                                                                    | partial | [budgets.md](budgets.md), 2026-11-11, all three within budget after the fixes; not measured again since                                                                                                                                                          |
| agent-skills: the spec limits and the validator pass, one copy per agent, `windsurf` an alias of `devin`, and the version agrees with the latest tag | pass    | on `main` of agent-skills: `npm run check` (905 tests, 58 skills valid, static eval 0 failing), `VERSION` and `package.json` say 0.4.0 and the latest tag is `v0.4.0`; the Python reference validator is not installed on this machine, the Node limits stood in |
| Docs, changelogs and the compatibility matrix updated; this report exists with its findings closed or listed                                         | pass    | `CHANGELOG.md` under Unreleased, this page                                                                                                                                                                                                                       |

## What was read and held

- **IPC and the preload.** The preload exposes five members, never `ipcRenderer`; the one `invoke` channel answers only a
  frame that shows the app's own page. The renderer's only raw HTML sink, the Markdown view, goes through DOMPurify.
  The main window is sandboxed with context isolation and no Node; `<webview>` guests lose their preload and Node and
  get a sandbox; permissions are denied unless listed.
- **Content-Security-Policy.** Scripts and workers only from the app, no `eval`, no inline script, no plugins,
  `base-uri` and `form-action` none; the header and the page's meta tag are the same string (a test).
- **Commands.** External programs run through `run()` with no shell, a time limit and an output cap; the Windows batch
  path quotes every argument. The CLI shim quotes the app path for `sh`. Discarding changes, the file editor, Cursor
  rules, task files and theme archives refuse paths and links that leave their folder.
- **Secrets.** Asynchronous `safeStorage`, `shouldReEncrypt` honoured, nothing in plain text on disk when the store
  refuses, the Linux `basic_text` warning; no IPC method returns a secret to the page. The data folder is `0700`.
- **The control API.** `127.0.0.1` only, a 32-byte token compared in constant time, the Host must be loopback and an
  `Origin` header is refused, `control.json` is `0600`. `mcp.write` maps a fixed tool table, shows a frozen copy of the
  arguments with hidden characters escaped, and runs exactly that copy after Allow.
- **The remote view and the guest share.** Off at every start, bound only to private IPv4 addresses, a peer must be
  private or loopback, the Host must name this computer (no DNS rebinding), a 32-byte token per link compared in
  constant time, 30 wrong links a minute per address, no script and no images on the pages (`default-src 'none'`), every
  chat and terminal text escaped. The two writes need the second switch, a same-origin form and a rate limit; an
  approval answer carries the prompt's fingerprint and offers only yes or no. A guest link shows one thread and only
  proposes a message, which the person sends or dismisses in the app.
- **The updater.** No token on any system; the feed is the public releases of `skribly/agent`; the macOS download is
  checked against the sha512 of `latest-mac.yml` before it is unpacked.
- **The window snapshot.** Only the renderer asks for it, the file name is random, the text recognition engines are
  found only in absolute PATH folders and run without a shell, and lines that look like secrets are masked.

## Findings

### 1. Medium: the switch "no network calls by the app" did not reach the app's own page

Fixed on `fix/w1a-audit`, with tests in `test/window-security.test.ts`.

- Where: `src/main/window-security.ts` (`secureAppSession`), `src/main/index.ts`.
- What: the switch gates every request of the main process, but the app page loads what its content names. A remote
  image in a task's or a skill's Markdown (DOMPurify keeps `<img>`, and the policy allows `img-src https:`), a badge in
  the Markdown preview of a README, or an avatar was fetched from its server while the switch was on. A cloned
  repository or a tracker task could so learn the person's address and when the text was opened, which the privacy
  sheet promises not to happen.
- Fix: while the switch is on, the app session cancels every `http:`, `https:`, `ws:` and `wss:` request that a page of
  it starts to an address off this computer. Requests of the main process (no web contents) keep their own gate; the
  browser panel, the plugins and the web audits have sessions of their own and are not touched.

### 2. Low: Open file without an editor could run a planted launcher

Fixed on `fix/w1a-audit`, with tests in `test/open-target.test.ts`.

- Where: `src/main/open-target.ts`.
- What: with no editor chosen, **Open file** hands the path to the system. The list of refused types missed launchers
  that run something when opened: a macOS `.terminal` file runs its command, `.workflow`, `.py` with the Python
  launcher, a Windows `.appref-ms` or `.settingcontent-ms`, disk images and others. An extensionless file with an
  execute bit opens in Terminal on macOS and runs. A link named `readme.md` that points at a `.terminal` file passed
  too. The path can come from a repository's audit findings, so a cloned repository plus one click could run code.
- Fix: a longer list of launcher types, checked on the name and on the real file behind a link, and, outside Windows,
  a refusal of any file with an execute bit. An editor may still open all of them.

### 3. Low: the macOS install script read paths as shell code

Fixed on `fix/w1a-audit`, with tests in `test/mac-updater.test.ts`.

- Where: `src/main/services/mac-updater.ts` (`installOnQuit`).
- What: the script that swaps the app bundle after quit was built by putting the app path and the new bundle's path
  inside double quotes. The new bundle's name comes from the downloaded zip, and `$(…)` or a `"` in either name would
  run as a command. The zip is checked against a sha512 from the same release, so this needs a bad release or a path the
  person chose, which is why it is low.
- Fix: the script is fixed text and gets the process id, both paths and the switches as arguments. The test runs it on
  throwaway folders named `Old $(touch ran).app` and `New"; touch "ran"; ".app`: the bundle is replaced, nothing runs.

### 4. Note: the IPC bridge and the control API looked methods up through the prototype

Fixed on `fix/w1a-audit`, with tests in `test/own-method.test.ts` and `test/control.test.ts`.

- Where: `src/main/ipc.ts` (`skribly:invoke`), `src/main/services/control.ts` (`callMethod`).
- What: `handlers[method]` and `METHODS[method]` also found what every object inherits: `valueOf` answered the method
  table, `constructor` answered its arguments. Nothing harmful was reachable, and both callers are already trusted (the
  app page, a holder of the control token), but an unknown name should be unknown.
- Fix: `ownMethod` in `src/shared/own-method.ts` answers only the table's own entries.

### 5. Low: the Fedora install test ran an unpinned container image

Fixed on `fix/w1a-audit`; `zizmor --offline .github/workflows` reports no high finding after it, and `actionlint` passes.

- Where: `.github/workflows/install-test.yml`, job `linux-rpm`.
- What: `container: fedora:latest` ran whatever the tag pointed at on the day of the run, inside a job that checks out
  the repository. The job reads nothing secret, which keeps it low.
- Fix: `fedora:45` pinned by its digest, the image `latest` pointed at on 2026-12-11.

### 6. Note: what stays as designed

- The macOS and Windows builds are unsigned, so an update is checked only against the sha512 that the same release
  publishes; whoever can publish a release can ship code. Signing is a later step.
- The `GrantFileProtocolExtraPrivileges` fuse stays on, because the built app loads its page from `file:` (checklist
  item 18).
- Tracker tokens reach the agents a task starts as environment variables, by design of the tracker skills.
- The remote view serves plain HTTP; its settings and the docs say it is for a network the person trusts.
- The privacy sheet (`src/shared/privacy.ts`) has no entry for images the page loads while the switch is off. They are
  now stopped when it is on; naming them in the sheet needs a sentence in every language file and is left for the next
  docs pass. Done later on 2026-12-11: the entry `page-images`, in every language file.

## Not checked here

These need an app window, a second device, a real account or another system, and stay with a person:

- The end-to-end specs with axe in every theme, the screenshots of every view and the tour's keyboard test
  (`npm run build && npm run test:e2e`, `npm run screenshots`).
- A new measurement of the light-app budgets (`npm run measure`); the last numbers in [budgets.md](budgets.md) are from
  2026-11-11, before 1.1.0 and 1.2.0 added the remote view, the guest share and the window snapshot.
- The in-app update from an installed release to the next one, and the installers on Windows and Linux.
- The remote view from a phone, a guest link from a second device, and the snapshot's Screen Recording prompt on macOS.
- The confirmation dialog of a `skribly mcp --allow-writes` write, which unit tests cover only with a fake dialog.
