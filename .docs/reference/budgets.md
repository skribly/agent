# Light-app budgets

Skribly Agent counts as light only when it measures as light. It has three budgets, and a feature that breaks one waits until it fits:

| Budget                 | Limit                                                                        |
| ---------------------- | ---------------------------------------------------------------------------- |
| First paint            | the window's first contentful paint within **2 s** of a cold start           |
| Memory                 | all app processes under **350 MB** after 30 s, with no agent pane open       |
| No polling when hidden | **0** while the window is hidden for 60 s (what counts is listed just below) |

## How it is measured

`npm run measure` (or `node scripts/measure.mjs`) starts the app with `--measure` five times and prints one JSON line with the medians. It
exits with 0 when all three are within budget and 1 otherwise. Run `npm run build` first. A packaged app can be measured
with `--app "/Applications/Skribly Agent.app/Contents/MacOS/Skribly Agent"`. Use `--help` for the other options.

- **Each run is a fresh process on an empty profile.** It gets a temporary home and data folder, so it never touches
  your settings, `~/.skribly/control.json` or the `skribly` command, and never collides with an app you have open.
  The first-run tour is marked done because on an empty profile it starts by itself and switches views every
  6.2 seconds. `--first-start` keeps the tour. "Cold" means a new process and profile; the system's file cache is not
  flushed, because that needs administrator rights.
- **First paint** is the `first-contentful-paint` entry of the window's page, as a clock time, minus the moment the
  script started the process.
- **Memory** is the sum of `workingSetSize` over `app.getAppMetrics()` 30 s after the main process started. That
  covers the main, GPU, utility and page processes, and no agent pane is open.
- **Polling while hidden.** One second after the window is hidden, the app counts for 60 s:
  - the timers that fire in the main process, of which those that repeat count as polling;
  - the timers that fire in the page;
  - the calls the page makes to the main process;
  - the network requests of every session and of Node;
  - the requests the control API receives.

  Main-process timers and IPC handlers are wrapped before any other module loads. Page timers are wrapped when the
  window is hidden: a timer that re-arms itself is caught on its next round, and an interval set up earlier shows up
  only through the calls it makes to the main process. The output names where each timer was set
  (`timerSites` for the main process, `rendererTimerSites` for the page), summed over all runs.

- **The login shell runs beside the window.** The app reads your login shell's environment (at most 5 s) while its
  window opens; agents, panes and the interface's requests wait for it. The empty home skips your shell files, so
  `--own-shell` gives the app a small wrapper as `SHELL` that starts your shell with your own home, and the first paint
  is measured with that shell running. The shell only reads its files. The script also prints how long
  `$SHELL -ilc true` takes with your home and with the empty one (`shell`). Until 2026-11-11 the app waited for the
  shell before it opened the window, and the first measurement below added the shell's time to the first paint instead.

The in-app part is `src/main/services/measure.ts`. Without `--measure` it does nothing (`test/measure.test.ts`).

## Numbers

Owner's machine: MacBook Pro, Apple M3 Pro (`Mac15,7`, 12 cores), 18 GB memory, macOS 26.6.2, arm64. Electron 45.1.0,
the built app (`out/`). Several other coding agents were building and testing on the same machine during every
measurement, so first paint is noisy. Rerun on a quiet machine before treating it as final.

### First measurement, 2026-11-11 (branch `feat/commit-through-mcp`)

This is the history the fixes below started from.

| 2026-11-11, five runs, medians                | First paint | With own shell | Memory     | Polling while hidden | Within budget |
| --------------------------------------------- | ----------- | -------------- | ---------- | -------------------- | ------------- |
| Empty profile, tour done (the budget profile) | 1,932 ms ✓  | 3,405 ms ✗     | 234.3 MB ✓ | 4 ✗                  | no            |
| First start, tour running (`--first-start`)   | 1,109 ms ✓  | 3,384 ms ✗     | 326.8 MB ✓ | 40 ✗                 | no            |

The budget profile, run by run:

- **First paint:** 1,281, 1,085, 1,932, 3,774 and 18,252 ms from process start; 316 to 16,780 ms from the start of
  navigation. The slowest runs coincided with builds by other agents.
- **Memory:** 231.9 to 291.6 MB. In the run that gave the median (234.3 MB): main 88 MB, GPU 48 MB, utility 31 MB,
  page 67 MB.
- **While hidden:** 4 main-process timer firings, all from one `setInterval`, and 0 page timers, 0 calls from the
  page, 0 network requests and 0 control API requests.
- **Own login shell:** 1,488 ms with the owner's home, 15 ms with the empty one. A run during heavy load timed 8.4 s,
  more than the app's 5 s wait.

### Second measurement, 2026-11-11, after the fixes (branch `fix/light-app-budgets`)

| 2026-11-11, five runs, medians                        | First paint | Memory     | Polling while hidden | Within budget |
| ----------------------------------------------------- | ----------- | ---------- | -------------------- | ------------- |
| Empty profile, tour done (the budget profile)         | 1,574 ms ✓  | 219.3 MB ✓ | 0 ✓                  | yes           |
| First start, tour running (`--first-start`)           | 1,552 ms ✓  | 319.0 MB ✓ | 0 ✓                  | yes           |
| Budget profile with the owner's shell (`--own-shell`) | 1,199 ms ✓  | 315.9 MB ✓ | 0 ✓                  | yes           |

The "with own shell" column of the first table is gone: the window no longer waits for the login shell, so the first
paint is measured with that shell running (`--own-shell`) instead of being computed.

- **First paint, budget profile:** 1,086 to 1,933 ms from process start, 428 to 760 ms from the start of navigation.
  First start: 789 to 15,452 ms (one run during a burst of builds by other agents). Own shell: 675 to 3,645 ms; the
  owner's login shell took 3,510 ms on its own during those runs, so in four runs of five the window painted before
  the shell answered.
- **Memory:** 177.3 to 318.4 MB with the tour done (median run: main 80 MB, GPU 45 MB, utility 27 MB, page 68 MB).
  First start: 248.4 to 408.1 MB, median 319.0 MB; the one run above 350 MB had the page at 142 MB after the tour
  visited the views. Own shell: 209.6 to 327.6 MB.
- **While hidden:** 0 main-process timers, 0 page timers, 0 calls from the page, 0 network requests and 0 control API
  requests in every run of every profile, with one exception: one first-start run made a single `chatsSet` call, the
  800 ms save debounce of `src/renderer/src/store/chats.ts:117`, set before the window was hidden in the run whose
  first paint took 15 s. It fires once and does not repeat; the median is 0.
- **Own login shell:** 1,281 to 3,510 ms with the owner's home across the three measurements, 12 to 41 ms with the
  empty one.

## What broke a budget, and what brought it down

The first measurement named these causes and changed nothing. Branch `fix/light-app-budgets` fixed them:

1. **Polling, 4 per minute: the Docker watcher.** `startDockerWatcher` in `src/main/services/docker.ts` sets a 15 s
   `setInterval` at startup. While Docker monitoring is on (the default) and the `docker` command is found, every round
   runs `docker ps`, even when the `docker events` stream already reports changes, and even with the window hidden.
   With monitoring off, the timer still fires and returns. What would bring it to 0:
   - start the interval only while monitoring is on;
   - poll only while the events stream is down;
   - refresh the container list from the stream instead.

   Crash and OOM alerts must still arrive while the window is hidden, which is why this was not changed here.

   **Fixed:** the interval runs only while monitoring is on and the events stream is down, and the list is refreshed
   from the stream. A first rerun still counted 2 to 3 main-process timers a minute: each container event scheduled a
   `docker ps` refresh, and another agent's test databases were created and removed about every 30 s. With every
   window hidden the list is now only marked stale and refreshed when a window is shown, restored or focused. Alerts
   still come from the stream (`test/docker-watcher.test.ts`).

2. **First paint with your own shell: the login shell blocks the window.** `index.ts` awaits `loadShellEnv()` (up to
   5 s) before `createWindow()`. With the owner's shell files this adds about 1.5 s in a normal run and up to the full
   5 s under load. Opening the window first and reading the shell environment in parallel would remove this. Agent
   detection and restored panes need the shell's `PATH`, so they would have to wait for it instead of the window, and
   that ordering change is its own task.

   **Fixed:** `src/main/startup.ts` opens the window first and reads the shell beside it; IPC requests, pane restore,
   editor detection, the control API, the Docker watcher and the updater wait for one shared promise
   (`test/startup.test.ts`).

3. **First start only: the tour runs while hidden.** The first-run tour (`Tour.tsx`) advances every 6.2 s whether or
   not the window is visible. Each step mounts a view, which loads its data (trackers, tasks, pipelines, skills,
   plugins), and the browser view loads its home page, `http://localhost:5173`. That gave 28 page timers, 7 calls to
   the main process and 1 network request a minute in the first-start runs. Pausing the tour while
   `document.visibilityState` is `hidden` would bring it to 0. That fix is a renderer change of its own.

   **Fixed:** the tour waits on its step while the window is hidden and goes on from it when the window is visible
   again (`test/renderer/tour.test.ts`).

4. **Memory has room**, at 234 MB with the tour done and 327 MB with it running. The page process
   is 85 to 130 MB once the tour has visited the views, against 67 to 88 MB without the tour.

   **Second measurement:** the medians are 219 MB and 319 MB, but one first-start run reached 408 MB (main 140 MB,
   page 142 MB). The first start is the profile to watch when a view is added to the tour.
