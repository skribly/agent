---
status: accepted
date: 2026-11-11
decision-makers: the maintainers; the change that turned on the Electron fuses took this default, and a later record can supersede it
---

# Run the `skribly` command through a headless mode of the app, not as Node

## Context and Problem Statement

The `skribly` command (`resources/cli/skribly.mjs`, which also serves `skribly mcp`) has no Node.js of its own: its shim ran the app's Electron binary with `ELECTRON_RUN_AS_NODE=1`, and the Skills view ran the agent-skills CLI the same way. Turning on the Electron fuses sets the `RunAsNode` fuse off, and with it the binary ignores that variable, which is the point of the fuse: the shipped app can no longer be used as a general Node interpreter. How do the command and the skills install keep working without a separate Node? (See `../reference/security.md`.)

## Considered Options

- A headless mode of the app binary, `<app> --skribly-cli <args>`, handled at the top of the main entry, which runs the CLI inside the app process.
- Keep `RunAsNode` on and leave the shim as it was.
- Ship a Node single-executable build of the CLI beside the app.
- Ask the person to install Node.js and run the script with the system `node`.

## Decision Outcome

Chosen option: "A headless mode of the app binary", because it is the plan's default: it needs no second binary, no download and no runtime on the person's machine, and the fuse stays off. The mode is decided in `src/main/index.ts` right after the imports, before anything else runs: it takes no single-instance lock, opens no window, sets no Chromium switch, hides the Dock icon on macOS, and runs the script in a Node worker thread of the main process (`src/main/cli-mode.ts`). The worker's `process.argv` is `[app, script, ...args]`, its stdout and stderr flow to the process's own, and the process's stdin is piped into it, so `skribly mcp` speaks JSON-RPC over stdin and stdout as before. A worker rather than a plain `import()` because the Electron main loop never ends by itself: the worker ends when its script is done (or calls `process.exit`), and its exit code becomes the app's, after the output is flushed.

The mode runs exactly one script, chosen by the app and not by the caller: the bundled `skribly.mjs`. No argument names a file, so the mode is not a general Node runner, and it works with no skills repository synced. The Skills view's install runs the agent-skills CLI of the synced repository in a worker thread of the running app (`src/main/services/script-worker.ts`), only when the person asks for it: a script from the data folder must never be startable by the shipped binary on its own.

The shims on all three systems call it in one form: `exec '<app>' --skribly-cli "$@"` on macOS and Linux, `"<app>" --skribly-cli %*` on Windows (in development the app folder follows the Electron binary). `scripts/release-smoke.mjs` writes the same form.

### Consequences

- Good, because `RunAsNode`, `EnableNodeCliInspectArguments` and `EnableNodeOptionsEnvironmentVariable` can be off in the shipped app while `skribly` and `skribly mcp` keep working with no Node install.
- Good, because the shim no longer names the script path, so moving resources inside the bundle cannot break an installed shim.
- Bad, because each `skribly` call starts the Electron binary with Chromium's start-up instead of a bare Node start: on an Apple-silicon Mac a warm `skribly --version` took 0.25 to 0.33 s and the first call after a build 3.6 s (2026-11-11, unpacked arm64 build).
- Bad, because Chromium also reads the arguments after `--skribly-cli`: a `skribly` argument that happens to be a Chromium switch is applied to that short-lived process. The CLI's own flags (`--project`, `--allow-writes`, `--json` and the rest) are not Chromium switches.
- Bad, because on Windows the binary is a GUI program: a console does not wait for it, so the `.cmd` shim must be the caller (a batch file waits for the program it starts), and the stdio pipes it inherits must reach Node. Stdout and stderr do, but the Electron main process gets Node's contentless stand-in for `process.stdin`, which ends at once although descriptor 0 holds the inherited pipe or file: the first release run of 1.1.0-beta.1 failed the smoke test on Windows with `skribly mcp` exiting 0 and no reply. `cliInput()` in `src/main/cli-mode.ts` therefore reads descriptor 0 itself on Windows when stdin is that stand-in.
- Bad, because Chromium on Linux ends at once without a display, and an MCP server often starts without one: Codex passes no `DISPLAY` to it, and a shell over ssh has none. Since 2026-12-28 the Linux shim therefore passes `--ozone-platform=headless` before `--skribly-cli` (measured on Linux x64, development build: 0.35 to 0.51 s per call, the same as with a display).

### Confirmation

`test/cli-shim.test.ts` checks the shim form on the three systems, the arguments of the mode, that only the bundled script is ever run (also with no agent-skills installed) and the script worker; `test/fuses.test.ts` checks the `afterPack` hook's fuse set. `npm run dist:mac -- --dir`, then `npx @electron/fuses read --app <app>` lists the three Node fuses as disabled, and the generated shim answers `tools/list`. On each system the release workflow runs `scripts/release-smoke.mjs`, which calls `skribly mcp` through the same shim.

## Confidence

Medium: on macOS (arm64) the unpacked build read its fuses as set, answered `tools/list` with 16 tools through the generated shim, and answered through `--skribly-cli` even with `ELECTRON_RUN_AS_NODE=1` set (so the variable is ignored); `test/cli-shim.test.ts` runs the real script through the worker. On Linux the release smoke test answered `tools/list` through the shim on the first run. On Windows it answered once stdin was read from descriptor 0 (2026-12-05, windows-latest, x64 unpacked build: the smoke test listed 17 tools through the `.cmd` shim, and the server also answered with stdin from a file, from a pipe closed after writing and through `cmd.exe /d /s /c`).

## Reopen when

The release smoke test fails on Windows (or Linux) on the `skribly mcp` step and the cause is the headless mode, or Electron changes how a main-process worker or the process's stdio behaves, or the start-up time of a `skribly` call becomes a complaint.

## Exit plan

Build the CLI as a Node single-executable application (`node --experimental-sea-config`, one binary per system and architecture, from `resources/cli/skribly.mjs`) in the release workflow, ship it in `extraResources/cli/`, and point `shimContent()` in `src/main/services/cli-shim.ts` at it; then delete `src/main/cli-mode.ts` and its branch in `src/main/index.ts`. The fuses stay as they are.

## More Information

Electron fuses: https://www.electronjs.org/docs/latest/tutorial/fuses (read 2026-11-11). Versions read on npm on 2026-11-11: `electron` 45.3.0 (the newest 45.x), `@electron/fuses` 2.1.3 (latest).
