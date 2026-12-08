# Plugins

A plugin adds something the Agent does not have: a command, a status item, a hook on tasks or the tracker, a pipeline
step, an audit rule, a view, a settings section or a language. It is a folder with a manifest and an ES module, it
runs in a hidden sandboxed window, and it can do only what its manifest declares and you granted. Nothing runs until
you enable it. The decisions behind this page are [ADR 0002](../adr/0002-plugin-api.md),
[ADR 0003](../adr/0003-plugin-code-in-a-sandboxed-renderer.md) and [ADR 0005](../adr/0005-extension-runtime-and-review.md).

← [Documentation index](../README.md)

## Where a plugin lives

`<data directory>/extensions/<name>/`, next to the store of the [Extensions](extensions.md) tab. The folder name is the
plugin's `name`. Your switches and grants are kept in `extensions/plugin-grants.json`, never in the plugin's folder.

```
extensions/sprint-panel/
  skribly-plugin.json     the manifest
  lib/index.mjs           the entry (main)
  views/sprint.html       the page of the view "sprint"
  settings/sprint.html    the page of the settings section "sprint"
  i18n/pl.json            texts for context.t in Polish
  data/                   what the plugin may write (declared with write)
```

## The manifest

```json
{
  "name": "sprint-panel",
  "displayName": "Sprint panel",
  "version": "0.1.0",
  "description": "Shows the days left in the sprint as a status item.",
  "apiVersion": "^1.0",
  "main": "lib/index.mjs",
  "permissions": [
    { "kind": "files", "paths": ["data"], "write": true },
    { "kind": "network", "hosts": ["api.example.com"] },
    { "kind": "commands", "programs": ["git"] }
  ],
  "contributes": {
    "commands": [{ "id": "sprint.refresh", "title": "Refresh the sprint" }],
    "statusItems": [{ "id": "sprint.days", "title": "Days left" }],
    "taskHooks": [{ "event": "done" }],
    "languages": [{ "code": "pl", "file": "i18n/pl.json" }]
  }
}
```

| Field         | Rule                                                                                                      |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `name`        | 2 to 50 lowercase letters, digits or dashes, starting with a letter; the same as the folder.              |
| `apiVersion`  | The API versions the plugin was built for: `^1.0`, `~1.0`, `>=1.0`, `1.0` or an exact version. Now 1.0.0. |
| `main`        | A `.js` or `.mjs` file inside the plugin; an ES module whose default export has `activate`.               |
| `permissions` | `files` (paths inside the plugin, read only unless `write`), `network` (https host names), `commands`.    |
| `contributes` | At least one of the nine kinds below. An unknown kind or a duplicate id is refused.                       |

| Kind               | Declared as                              | The entry answers with                                       |
| ------------------ | ---------------------------------------- | ------------------------------------------------------------ |
| `commands`         | `{ id, title }`                          | `commands[id]()`                                             |
| `statusItems`      | `{ id, title }`                          | `statusItems[id]()` returning the text                       |
| `taskHooks`        | `{ event }`: started, stageChanged, done | `taskHooks[event](task)`                                     |
| `trackerHooks`     | `{ event }`: taskChanged, commentAdded   | `trackerHooks[event](item)`                                  |
| `pipelineSteps`    | `{ id, title }`                          | `pipelineSteps[id]({ project })` returning `{ ok, summary }` |
| `auditRules`       | `{ id, title, severity }`                | `auditRules[id]({ project, files })` returning findings      |
| `views`            | `{ id, title }`                          | nothing: the page `views/<id>.html`                          |
| `settingsSections` | `{ id, title }`                          | nothing: the page `settings/<id>.html`                       |
| `languages`        | `{ code, file }`                         | nothing: a flat JSON object of texts for `context.t`         |

A handler the entry returns but the manifest does not declare is ignored and named in the plugin's log.

## The entry

```js
export default {
  activate(context) {
    return {
      statusItems: {
        'sprint.days': async () => {
          const sprint = JSON.parse(await context.files.read('data/sprint.json'))
          return context.t('sprint.days', { days: sprint.days })
        }
      }
    }
  }
}
```

The types are in the package `@skribly/agent-plugin` (generated in `packages/agent-plugin`). The entry is loaded
straight from the folder, so it cannot import packages: it bundles what it needs or uses none.

`context` has `files.read` and `files.write` (paths relative to the plugin), `net.fetch` (https only, declared hosts,
no redirect followed, the answer cut at 1 MB), `programs.run` (a declared program name, an argument list, no shell,
at most 60 s), `t` and `log`. A call outside what is declared and granted fails with the reason, and the refusal is in
the plugin's log.

## The sandbox

The entry runs in a hidden window with Chromium's sandbox: no Node, no `require`, no `process`. Every request of the
window is cancelled except the plugin's own files, so `fetch` and `XMLHttpRequest` fail; `window.open` and navigation
are refused; every permission (camera, notifications and the rest) is refused. WebRTC is removed from the page
(`RTCPeerConnection` and its kin are `undefined` and cannot be defined again), the window sends no UDP outside a proxy
and its proxy leads nowhere, so no peer connection can reach a host either; WebSocket, EventSource and service workers
fail too. The only way out is `context`.

Pages of views and settings sections are shown over the page area of the main window, in the plugin's own locked
session with the same rules: no request but the plugin's own files, no WebRTC, no window, no dialog and no navigation
except to another page of the same plugin. **Go to the plugin page** moves the keyboard into the page and Escape
brings it back. In API 1.0
they are static: their own scripts and styles, no requests.

What the plugin may write (`files` with `write`) is its data: it is never served as a page or a script, it does not
count as a change of the plugin, and the manifest, the entry, the pages and the language files may not lie in it. Paths
are compared the way macOS and Windows open them: `Data/`, `DATA/`, another Unicode form of the name or (on Windows)
`data./` are the same folder as `data/`. Name the entry, the pages and the language files exactly as they are on disk.

## Enable, change, disable, remove

- A plugin found in the folder is off. Enabling it records which of its declared permissions you grant.
- Any change of the plugin's files (a rebuild, a pull, an edit), except its data, turns it off and marks it changed
  until you review and enable it again.
- Disabling stops it and keeps the grants for the next review; removing moves the folder and its history to the
  system trash.
- Enabling enables what the review showed. If the plugin's files change between the review and the press of
  **Enable**, the enable is refused, the change is kept in the history, the files go back to the last enabled version
  and the page asks you to review again. Files named by a `.gitignore` of the plugin are part of the review too.
- Every enable is a commit of the plugin's history, which the app keeps in `plugin-repos/<name>.git` of its data
  folder. The review shows the change since the last enable and can restore any earlier commit as a new one (the
  plugin is then off until you enable it again).
- Do not put a `.git` folder or file in a plugin: such a plugin is refused, because git would read its settings
  outside the sandbox. Keep the plugin's source in a repository of its own and copy the built folder in, or let the
  app keep the history.

## The review page

**Extend the agent** is the last item of the activity bar and is also reached from Settings → Extensions. It lists the
plugins of the extensions folder with their state (off, enabled, running, changed since enabled, has errors). For one
plugin it shows what needs fixing, what it adds, each declared permission in plain words with a box to tick, the
change since the last enable (or all its files before the first one), the history with **Restore** on every commit
and the plugin's log. **Enable with the selected ones** grants only what is ticked; an enabled plugin offers its
commands, status items and pages under **Use the plugin**. **Run the plugin's tests** asks first, because the tests
are the plugin's code running outside its window; the question and the result name the protection the run gets (see
[The sandbox around code runs](#the-sandbox-around-code-runs)).

- A plugin starts on its first use and stops when it is disabled, removed or changed and when the app quits. At most
  eight run at once. Starting has 15 s and each call 30 s.
- A request of a plugin is a network call of the app: the switch "no network calls by the app" (Settings → Privacy
  and network) stops it, and the privacy sheet lists it as "Plugins from extensions".

## The sandbox around code runs

In short: **code runs are sandboxed and offline, and plugins cannot install packages.**

The plugin's own code runs outside its window in two cases, each only after you agree: the tests and `node <file>`
runs you allow while an agent builds the plugin, and **Run the plugin's tests** on the review page. Both go through one
runner (`resources/hooks/plugin-sandbox.mjs`), which puts an operating-system sandbox around the run where the system
has one and says which protection applied: in Claude Code's question during a build, beside the build pane, in the
review page's question and above the test result. The sandbox is always offline; there is no network-allowed variant.

| System                        | Protection                                                        | Shown as                  |
| ----------------------------- | ----------------------------------------------------------------- | ------------------------- |
| macOS                         | `sandbox-exec` with a profile written for the run                 | Sandbox: macOS profile    |
| Linux with bubblewrap         | `bwrap` with the system read-only and new namespaces              | Sandbox: bubblewrap       |
| Linux without a working bwrap | none: the run still asks, with a warning to install bubblewrap    | No sandbox on this system |
| Windows                       | none: no ready equivalent yet, the run still asks, with a warning | No sandbox on this system |

- **macOS.** The profile denies everything by default. It allows reading the system paths node needs, the library
  trees of Homebrew and MacPorts, the node binary itself and the exact package folder of npm (or pnpm, yarn), reading
  and writing only the plugin folder and a fresh temporary folder of the run, starting only node (for `npm test` also
  the system shell, `/usr/bin/env` and the plugin's `node_modules/.bin`), and no network: no TCP or UDP to any address
  (the internet, your LAN, this machine), and Unix sockets only inside those two folders. `sandbox-exec` is deprecated
  by Apple but still ships; the app checks that a sandboxed probe run works before it promises it.
- **Linux.** bubblewrap binds `/usr`, `/bin`, `/lib*` and the few files of `/etc` that name resolution and TLS need
  read-only, the node binary and the package manager's folder read-only, and the plugin folder and the run folder
  writable; `/tmp` is empty and private. The run always gets new pid, ipc, uts and network namespaces
  (`--unshare-net`, so only a loopback of its own), a new session, and dies with its parent. When `prlimit` is
  installed, the run's address space is capped at 16 GB. A Linux without `bwrap`, or where it does not work (for
  example when unprivileged user namespaces are switched off), gets no sandbox and the warning says so:
  `apt install bubblewrap`, `dnf install bubblewrap` or your distribution's package.
- **Windows.** Windows has no ready command-line sandbox like `sandbox-exec` or `bwrap`: an AppContainer needs a
  native helper the app does not ship yet, and Windows Sandbox exists only on the Pro and Enterprise editions. So the
  runs keep the question, with "No sandbox on this system" beside it, and run with your rights (with the environment,
  time and memory limits below). An AppContainer or Windows Sandbox runner is a planned follow-up.
- **On every system.** The run starts with an allowlisted environment: the language and terminal variables, a `PATH`
  of node's folder and the system folders, and on Windows the few variables a program needs to start. Tokens, keys,
  `GIT_*`, `npm_config_*`, `SSH_AUTH_SOCK`, your `NODE_OPTIONS` and everything else are dropped. `HOME` and the
  temporary folder point at the run folder, and so do the npm cache and config, so no `.npmrc` with a token is read.
  Node gets a 2 GB heap limit. Tests stop after 2 minutes, and on a timeout the whole process group (on Windows the
  whole process tree) is killed. The run folder is deleted afterwards.
- **Never silently open.** When the build pane or the review page told you a run has a sandbox and the sandbox is
  missing at the moment of the run, the run is refused. A path that cannot be written into the profile safely, or a
  folder the run could read or write that is the file system root, your home folder or a folder above it, refuses the
  run too.

**Package installs** are not available for plugins. A plugin is self-contained: it uses Node built-ins and the
`@skribly/agent-plugin` types, and any third-party code is copied as plain files into the plugin folder (for example
`vendor/`, with its licence), where the review page shows every line of it. The build guard refuses `npm install`,
`npm ci`, `npm add`, pnpm, yarn and bun installs, the runner refuses them too, and discovery refuses a plugin whose
`package.json` declares `dependencies`, `devDependencies`, `optionalDependencies` or `peerDependencies` (except
`@skribly/agent-plugin`, which needs no install) or that has a `node_modules` folder anywhere, with the reason
"plugins can't install packages; copy the code into the plugin". This changed after 1.2.0, where a build could install
packages after asking.

The sandbox covers what the code can reach on your machine; it does not make a test correct. Read what the agent
wrote before you allow a run, as before.

## After an app update

- **API versions.** `apiVersion` in the manifest is the plugin API range the plugin was built for; without it the
  plugin targets the current API. The app runs the current API major and, from the next major on, the previous one
  through shims. A plugin outside that range is never loaded: it is switched off and listed as **Needs an update**
  with the reason ("built for an older Agent, needs an update", or "built for a newer Agent, update Skribly Agent").
  A broken plugin never stops the app from starting.
- **Ids.** Every command, status item, view and settings section is known as `<plugin>.<id>`. Plugin names are
  unique, so plugins never clash with each other. If a later app version has a built-in with the same qualified id,
  the built-in wins: the plugin's entry is hidden, the review page names it and the plugin's log says why. Nothing
  is overwritten.
- **The app's own files.** On the first start after an update the app moves `extensions/plugin-grants.json`,
  `extensions/index.json` and the layout of `plugin-repos/` to the formats it knows, keeping the old file beside it as
  `<file>.v<old>.bak`. A file in a newer format (after a downgrade) is left alone. Running it again changes nothing.
  No plugin folder is touched, so the digest each switch is bound to stays the same and enabled plugins stay enabled.
- **Repair.** A plugin switched off for its API shows **Update for this version**. It opens **Change this extension**
  with the reason and the list of API changes as the wish. Your agent starts only when you press **Build**, under the
  same guard, time limit and budget, and the result goes through the review before you enable it.

## Build a plugin from a wish

You do not have to write a plugin yourself. In **Extend the agent**, press **Describe a new extension**:

1. Describe what you need in your own words ("a view with a counter that counts button clicks"). The plugin name is
   suggested from the wish; change it if you like (2 to 50 lowercase letters, digits or dashes).
2. Pick the coding agent that builds it. Only agents the app can guard may build: **Claude Code** and **Codex**. Other
   installed agents are listed but cannot be chosen yet.
3. Check the time limit (30 minutes by default, 5 to 120) and the budget (2 USD by default, 0.25 to 10). There is no
   network for the build and no package install: the plugin is self-contained.
4. Press **Build**.

The app writes `BRIEF.md` into `extensions/<name>/` from the versioned template `resources/extension-brief.md`: your
wish, where the `@skribly/agent-plugin` types and this guide are (both ship with the app), the manifest rules and the
allowed permissions, what to deliver (`PLAN.md` first, then the code, tests run by `node --test` and a `README.md`), no
network and no package install (third-party code is copied into the folder), never touching the app or another plugin,
and how to run the tests. The brief is
committed as the first step, and the agent starts in a pane in that folder with "read BRIEF.md and follow it" as its
first prompt.

### The guard

- **Claude Code** runs with a settings file of the build (in `extension-builds/<name>/` of the data folder, outside the
  plugin, so the agent cannot change its own guard) and with project settings switched off (`--setting-sources user`),
  so a settings file planted in the folder is never read. Its pre-tool hook judges every tool call:
  - allowed: reading anywhere, edits inside the plugin folder, reading commands with the options on their own allowlist
    (`ls`, `cat`, `head`, `tail`, `wc`, `grep`, `rg`, `find` with tests only, `tree`, `file`, `diff` and a few more),
    `mkdir -p` and `touch` on plain paths inside the folder, `cd` into a plain path inside it;
  - asked: running the plugin's own code (`node --test` with a few test options, `npm test`, `node <file>` with no
    option); you answer in Claude Code's own prompt in the pane. The command you are asked about is rewritten so that
    each part that runs code goes through the sandbox runner (`node …/plugin-sandbox-run.mjs …/guard.json node --test`),
    and the question names the protection it gets (see [The sandbox around code runs](#the-sandbox-around-code-runs));
  - refused: writes anywhere else, agent and package manager configuration inside the folder (`.claude/`, `.mcp.json`,
    `CLAUDE.md`, `AGENTS.md`, `.cursor/`, `.codex/`, `.gemini/`, `GEMINI.md`, `.npmrc`, `.yarnrc*`) and `.git`,
    deleting, git and `gh`, a program named by a path (`./sort`, `bin/node`), any option not on a command's allowlist (`sort -o`, `rg --pre`, `tree -o`, `file -C`, a
    `find` action), unquoted globs, braces, `~` and brackets, `$`, backticks, redirects and background jobs, node
    options that load other code in any spelling (`--require=`, `--import`, `--loader`, `-r`, `-e`, `-p` ...),
    every package install (`npm install`, `npm ci`, pnpm, yarn, bun), downloaders and tools that run downloaded code
    (`curl`, `wget`, `npx`, `bunx`, `deno`, `pip`, `npm exec`) and the web tools.
    A path is judged by where it really is, through links. Each refusal goes back to the agent with its reason. The hook
    fails closed and needs `node` on the PATH.
- **Codex** runs in its own `workspace-write` sandbox in the plugin folder with approvals on request, no network and no
  `AGENTS.md` read from the folder.
- The agent never runs in a full-access mode.
- What remains: the guard reads command lines; the operating-system sandbox applies to the runs it sends through the
  runner. On macOS and on Linux with bubblewrap an allowed run can write only inside the plugin folder and is offline;
  on Windows, and on a Linux without a working bwrap, it runs with your rights after the question, and the pane and the
  question say so. Codex runs its commands in its own
  `workspace-write` sandbox; a command Codex asks to run outside it, and you approve, is not covered by the app's
  runner. The review page refuses a plugin that carries agent or package manager configuration.

### The pane, the limits and the steps

Beside the agent's terminal the pane shows the time left, the session cost against the budget and the steps saved.
The app stops the agent when the time limit or the budget is spent. The cost of a Claude Code build is read from its
own session file (the app gives the session a fixed id) and priced like the usage board; it needs your consent to read
Claude Code's history (Settings → Privacy). Without it, or for Codex, only the time limit applies and the pane says so.

Each finished turn of the agent commits the folder into the plugin's history when it changed. When the agent exits
(the brief tells it to end its session when its tests pass) or you press **Stop and review**, the last state is
committed and the review page of the plugin opens: what it adds, its permissions in plain words, the diff and the tests
on click. Nothing is enabled automatically; you enable it as any other plugin.

### Change an extension

On the review page of a plugin, **Change this extension** opens the same form with the name fixed. The new wish goes
into `BRIEF.md` (the old one stays in the history), the agent reads the plugin's files first and changes only what the
wish asks, and the result is a new reviewed commit. An enabled plugin counts as changed until you review and enable it
again.

One build runs at a time. A build stopped before it wrote a manifest leaves a folder the list does not show; a new
wish with the same name continues in it.

## Extension profiles

A profile is a named set of plugins, each kept with the wish it was built from. It lets you carry your extensions to
another computer as one file and build them again after an update. In **Extend the agent**, press **Profiles**.

- **Save.** **Save plugins as a profile** lists the plugins found now, each with the prompt for a rebuild read from its
  own history: the first wish and every change you asked for later, in order (an **Update for this version** repair is
  left out). A plugin you made by hand has no wish, so its manifest description is filled in for you to correct.
  Untick the plugins you leave out, name the profile and choose where it lives:
  - **Mine (this computer)**: `profiles.json` in `extensions/` of the data folder;
  - **Team (in the repository)**: `.skribly/extensions/profiles.json` of the open project, shared through git. It
    needs an open project whose folder can be written.
- **Pick.** With a project open, **Profile of project …** picks the profile of that workspace. The pick stays in your
  data folder, never in the repository.
- **Export and import.** **Export profiles** (or the button beside one profile) writes one JSON file
  (`skribly-extension-profiles`, version 1). **Import profiles** shows what the file holds before anything is written;
  a profile with the same id is kept unless you tick **Replace the profiles that are already there**. A file larger
  than 1 MB, a bad entry or text that looks like a secret refuses the file with every problem listed at once.
- **Rebuild.** Under each profile the plugins that are not on this computer, or that the app switched off because they
  were built for another plugin API, are listed with **Build again**. It opens the wish form with the plugin's name
  and its kept prompt (for another API, **Change this extension** with the repair brief and the kept wish). Your agent
  starts only when you press **Build**, under the same guard, time limit and budget.

A profile holds names and prompts only. It never carries a switch or a granted permission, so neither a cloned
repository nor an imported file enables anything: every rebuilt plugin goes through the review page before you
enable it.

## Deeper changes: the fork path

A plugin adds to the app; it cannot change the app itself. For a change of the Agent's own code (a view of its own, a
service, a fix), work in a copy of its source and try it as a separate development build. In **Extend the agent**,
press **Deeper changes**.

1. **The source.** **Clone the public repository** clones `github.com/skribly/agent` into `agent-fork/source` of the
   data folder. **Point to your clone** takes a clone you already have: the top folder of a git repository whose
   `package.json` names the package `skribly-agent`. In your own clone the next step adds a worktree and the branch
   `fork/<name>` there.
2. **A change.** Name it (2 to 40 lowercase letters, digits or dashes) and press **Create the worktree**. The app makes
   a git worktree in `agent-fork/worktrees/<name>` on the branch `fork/<name>`, from `develop` of the source (for the
   app's own clone it fetches `develop` first), because pull requests go to `develop`. A branch of that name that is
   already there is picked up again.
3. **Your agents.** **Open as a project** adds the worktree to your projects, so your coding agents, the diff and the
   commit work there as in any project. Commit what you change.
4. **Build.** **Build** asks first, then runs `npm ci` and `npm run build` in the worktree: the install and build
   scripts of that source run with your rights and download packages from the npm registry. The log shows the output.
5. **Try it.** **Start the development build** starts the worktree's own Electron on the built app, with its own data
   folder (`agent-fork/data/<name>`) and its own entry in the system password store. It never replaces the installed
   app or touches its data folder, and it leaves alone what belongs to the installed app: the `skribly:` links, the
   local API file `~/.skribly/control.json` and the `skribly` command. **Stop the development build** ends it with its
   helper processes; one runs at a time, and all stop when the app quits. A change whose source does not have
   `src/main/fork-build.ts` (a base from before the fork path) is never started, because it would not keep those apart.
6. **Pull request draft.** **Pull request draft** shows the commits over `develop` and a title and text made from them,
   which you edit. Nothing is sent until you press **Create the pull request draft**. Then the GitHub CLI (`gh`, with
   its own login) checks who you are and whether you may push to `skribly/agent`; if not, it makes your fork of it
   (`gh repo fork`) when it is missing. git pushes the branch there with gh's credential for that one push, and
   `gh pr create --draft` opens the draft against `develop`. Nothing is merged. Uncommitted files or no commit refuse
   the draft.

**Remove** (the bin beside a change) asks first, stops its development build, removes the worktree and its data
folder and keeps the branch `fork/<name>` in the source, so you can make the change again from it. With uncommitted
files the question says they will be lost.

The development build is your own build of the source you chose, so it runs with your rights, like `npm run dev` in a
terminal. The fork path never starts by itself: cloning, building, starting and the draft each wait for your click,
and the switch "no network calls by the app" stops the clone, the build and the draft (the privacy sheet lists them as
"Fork of the agent (deeper changes)").
