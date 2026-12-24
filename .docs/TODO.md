# Skribly Agent: TODO

The desktop workbench for AI coding agents. Repository `skribly/agent`, an app repository.

Generated on 2026-12-11 from the Skribly roadmap. Everything above "Local tasks" is generated and replaced on the next run. Finished work is listed in `.docs/archive/DONE.md`.

## State

- Skribly Agent 1.1.0 was released on 2026-12-05 for macOS, Windows and Linux, and the repository is public under the MIT licence: About and authors, MIT notices, the public update feed and self-update, the release workflow, prompt suggestions and the plugin manifest (about 2,100 tests).
- Extending the Agent with your own features comes next.
- Progress, estimated: 80% (121 of 152 tasks done: plan 35 of 57, local 86 of 95; every task counts as one).

## Next

- [ ] **Local folder names.**
- [ ] **Run the first release train 0.3.**
- [ ] **The Agent installs `@skribly/core` and `@skribly/ui` 0.3.0.**
- [ ] **Releases only from tags, to the public home, with the right update feed.**
- [ ] **A tag on the public repository builds and publishes every installer.**
- [ ] **Auto-update proven on every system.**
- [ ] **Old installs find the new home.**
- [ ] **Review and enable.**
- [ ] **Extension safety and cost.**
- [ ] **The whole Agent tested.**
- [ ] **Community files of both repositories.**
- [ ] **How each agent reports its state.**
- [ ] **The local hook endpoint.**
- [ ] **Hook installers for Claude Code, Codex, Gemini and Cursor.**
- [ ] **The ACP client.**
- [ ] **Install agents from the ACP Registry.**
- [ ] **"Open in Skribly Agent".**
- [ ] **Post states and `STATE.md` hand-offs to Tracker sessions.**
- [ ] **MCP configs with safe defaults.**
- [ ] **TASK.md with AGENTS.md, and the profile in place of "adapt".**
- [ ] **The privacy ledger, and the cost tool.**

## Standards

- Built on `@skribly/core` and `@skribly/ui`; every screen looks like ui.skribly.pl and skribly.pl, with no own colours or component CSS where the kit has one.
- Modular monolith in vertical slices: one public `index.ts` per module, one composition root, boundary checks in CI.
- English for code, names, docs and commits; every user-facing text in Polish and English language files with the same keys.
- One multi-line header comment per file and no other comment (`node .tools/check-comments.mjs`); builds ship no comments and no public source maps.
- Work lands on `develop` through short branches; `main` takes only merges from `develop`. Conventional Commits, no AI trailers, explicit paths staged.
- The same scripts everywhere (`setup`, `dev`, `build`, `start`, `typecheck`, `lint`, `format`, `format:check`, `test`, `test:e2e`, `check`; apps also `db:migrate`, `db:seed`, `db:reset`), the Prettier and oxlint presets of core, Node 26.
- Apps start on a clean machine with `npm run setup && npm run dev`: plain SQL migrations, a base seed and a demo seed in Polish and English.
- Ready for phones: every screen works at 390 px, apps install as web apps, card collections become the kit's swipe rows.
- Public pages: SEO, WCAG 2.2 AA as a target, Lighthouse budgets; never a price, a client or an employer.
- Docs move with the code: language files, `.docs/`, `CHANGELOG.md` and the docs.skribly.pl page change in the same merge.
- `AGENTS.md` is the one instruction file; the files each coding agent reads are generated from it.

## Local tasks

The repository's own tasks, kept by the generator: `- [ ] **Title.** One or two sentences.` under `###` headings. A ticked task moves to `.docs/archive/DONE.md` with the date on the next run.

### ACP, what is left after the transport (W3-A-T15, W3-A-T16)

- [ ] **ACP session mode in a pane.** Start an agent from the registry list in a pane through `AcpClient`, beside the PTY sessions.
- [ ] **Approvals from ACP.** Bridge `session/request_permission` to the approval queue under the pane, with the same buttons as PTY approvals.
- [ ] **Pane state from ACP.** Map `session/update` (plan, tool calls, `stopReason`) to the pane's working, waiting and finished states.
- [ ] **The ACP Registry page in Settings.** List the registry's agents with their read-only install text, and install only after a confirmation.

### Skills

### Plugin sandbox

- [ ] **OS sandbox on Windows.** Plugin code runs (the approved test and node runs of a build, the review page's tests) get the macOS profile or bubblewrap, but Windows has no built-in equivalent, so they still only ask and run with the person's rights; try an AppContainer (low-box token with only the plugin folder granted) or Windows Sandbox (`.wsb` with the folder mapped, Pro and Enterprise only) and keep "ask" with the warning wherever neither is there.

### Moved into the release package

The "Extend the Agent" items and the requests of 2026-11-15 (language select in the built app, sidebar fold button, label colour picker, everything configurable) are tasks of the public release package now; see "Next".

### Left out on purpose

The login bypass for screenshots (risky), the dictation command bar and voice input (a dedicated dictation tool does it better), the same task in several projects (niche).

### Testing and errors through the Agent (2026-11-20)

- [x] **End-to-end tests from an issue.** For an issue, the Agent drafts Playwright tests from its acceptance criteria, runs them in a worktree and attaches the result with screenshots and steps as evidence; a person decides what is merged.
- [x] **Visual regression after a deploy.** Screenshots of a site's key pages before and after a release, compared with a tolerance; the report shows only the areas that changed.
- [ ] **One MCP entry for every session.** The Agent sets up the Skribly MCP server for every agent session it starts, so each coding agent sees the same tools.

### Sessions, ideas from T3 Code (2026-11-28)

### Agents and the machine, ideas from T3 Code (2026-11-28)

### Git and pull requests, ideas from T3 Code (2026-11-28)

### Pipelines, ideas from T3 Code workflows (2026-11-28)

### To look at, ideas from T3 Code (2026-11-28)

### Composer and sessions, more ideas from T3 Code (2026-11-28)

Ideas taken from the open-source T3 Code project (https://t3.codes/, MIT) that were not already on this list. Voice input stays left out on purpose.

### Source control and the workspace, more ideas from T3 Code (2026-11-28)

- [x] **Capture a window with its on-screen text.** A snapshot of a desktop window plus the text the system can already read from it, attached to the draft, so the agent can see a UI you cannot paste.
- [x] **Remote control while the app is open.** A phone or browser on the local network (or a tunnel the person already hosts) can view a session, send and approve, only while the desktop app stays awake; no Skribly cloud relay and no T3 Connect.
- [x] **Share a thread with a guest, locally.** A link on the local network lets a teammate follow one session in their browser and propose a message; you send or dismiss each one. The share lasts only while the app is open.

### Hardening of the features from T3 Code (2026-12-06)

- [x] **README features.** Name the session, chat and pull request features from this round in the README once they are on `develop`. The 1.1.0 features are listed; the features of this round still need their lines.
- [x] **A how-to page for the session tools.** Pin and snooze, stash, rewind, goals, compaction, the usage-limit badge, pull request watching, pools and the policy in one page of `.docs/how-to`, and the same on docs.skribly.pl. The `.docs/how-to` page is in, and docs.skribly.pl has it since skribly/docs#78 was merged on 2026-12-06.

### Ideas from T3 Code (December 2026 review)

Ideas from the December 2026 commits of T3 Code (https://t3.codes/, MIT) that the Agent does not have yet.

- [ ] **Pasted API keys as chips, and a secret from the composer.** When a pasted draft holds something that looks like an API key, show it as a chip that can be reviewed and stored securely instead of leaving the key in the text, and let a person add a secret to a message from the composer.
- [ ] **Resume after a usage-limit reset.** When an agent stops on a usage limit, offer to continue the session after the reset time instead of only showing the badge with the reset time.
- [ ] **Settle a session automatically.** Settle a finished session after a chosen number of days without activity, or when its pull request is merged.
- [ ] **Mask secrets while the screen is shared.** Hide API keys, account details and pairing codes in the window while it is shared or recorded.
- [ ] **Warn when a session's working folder is missing.** When the folder of a session no longer exists, say so instead of starting the pane in the home folder without a word.
- [ ] **Notify only when a session needs a person.** Desktop notifications skip turns that only finished and fire when a session waits for an approval, an answer or another decision.
- [ ] **Reorder the chat queue and send now.** Queued messages can be moved up or down, and one of them can be sent into the running turn now; today a queued message can only be removed.
- [ ] **Recall earlier prompts with the up arrow.** In an empty composer, Up and Down step through the prompts sent earlier.
- [ ] **Send and go to the next session that waits.** A shortcut sends the message and opens the next session that waits for a person.
- [ ] **Session groups across projects.** Group related sessions from different projects under a name, and pin, settle or fold a whole group together.
- [ ] **A file too large to attach inserts its path.** When an attachment is over the size limit, put the local file path into the draft instead of refusing the file.
- [ ] **Text in an image annotation.** Besides the pen, arrows and boxes, write a short text on an image before it is sent.
- [ ] **Search in a terminal.** Find text in the scrollback of a terminal pane and step through the matches.
- [ ] **A subagent panel with a list.** List the subagents of a session with their state, not only their count.
- [ ] **Ctrl+Tab between recently used sessions.** Switch to the previous session and step through the recently used ones, like recent windows.
- [ ] **Update agent CLIs automatically.** An optional setting installs a newer version of an agent's CLI; today the Agent shows the new version and updates only after a confirmation.
- [ ] **A session in its own window.** Open one session, with its files, diff or terminal, in a separate window.
- [ ] **Gate scripts for scheduled tasks.** A scheduled run first runs a small script and starts the agent only when the script says there is work, so an idle run spends no tokens.
- [ ] **Choose the GitHub account of a repository.** To verify: when `gh` is signed in to several accounts, use the one that belongs to the repository.
- [ ] **Expand a skill into the prompt with a colon.** To verify: typing `:` in the composer inserts the text of a local skill.
- [ ] **Artifacts of a pull request.** To verify: show the build artifacts of a pull request beside its changes.
- [ ] **Install and sign in to agents from the welcome screen.** To verify: the welcome screen offers to install a missing agent CLI and to sign in to it; the ACP Registry page in Settings is a separate task.
