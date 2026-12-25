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

### Ideas from T3 Code (last 3 months review)

Ideas from the commits of T3 Code (https://t3.codes/, MIT) from 2026-09-24 to 2026-12-24 that the Agent does not have yet, checked against `develop`. They come after the December 2026 review above and do not repeat its items. The numbers are pull requests of pingdotgg/t3code.

#### Chat and composer

- [ ] **Quote selected lines of a file into the composer.** Selecting lines in a file or a diff offers "Quote", which puts the lines with their path and line range into the chat composer, so a comment can be written about them; today a selection in the editor is sent to a session through a dialog, and only a selected span of an agent answer can be quoted (#52099, #44977).
- [ ] **A shortcut to quote the selected text.** A key quotes the selected span of an agent answer into the composer; today this takes the "Quote the selection" button (#52017).
- [ ] **Reply to one earlier answer.** A reply action on an agent answer puts a "Replying to" bar above the composer that names the answer, and the sent message carries the quoted answer, so in a long chat it is clear which answer a message is about (#33124, #34181, #15703).
- [ ] **Jump to the previous or next turn.** Shortcuts scroll the chat to the previous or next message of the person (#57270).
- [ ] **Find in the current chat.** A find bar searches the messages of the open chat and steps through the matches (#10439).
- [ ] **Open a chat at your last message.** An optional setting opens a chat with your last message at the top, so a long answer can be read from its start; today a chat always scrolls to its end (#54974).
- [ ] **Reference another project from the composer.** The composer can attach the folder of another project, so the agent can read it (#44864).
- [ ] **Run a shell command from the chat.** A command typed in the chat composer runs in a terminal of the same folder, and its output is shown with the chat (#13060).
- [ ] **Show when the model or the effort changes.** The chat shows a small row where the model or the reasoning effort was switched (#28995).
- [ ] **Render Mermaid diagrams.** A Mermaid code block in a Markdown preview or a document is drawn as a diagram (#15067, #21472).

#### Sessions and search

- [ ] **Remember recent session searches.** The session history search keeps the last searches, so one of them can be picked again or cleared (#45130).
- [ ] **Exact phrase search.** A search query in double quotes finds only the words together and in order (#37700).
- [ ] **Mark a session as unread.** A seen session can be marked as unseen again, from its menu or with a shortcut, so it comes back to the attention inbox (#56430).
- [ ] **Session actions from the command palette.** The palette can pin, snooze or settle the current session (#40742).
- [ ] **Regenerate a chat title.** A chat title written by the short-text model can be generated again (#33987).
- [ ] **Instructions for chat titles.** A setting adds your own instruction to how chat titles are written (#21882).
- [ ] **Labels on sessions.** A session can get a label, and the session list can be filtered by it (#29053).
- [ ] **Keep the computer awake while agents work.** An optional setting keeps the computer from sleeping while a session works (#34128).

#### Files and layout

- [ ] **Preview images and other files.** An image, PDF or similar file opened from the file tree is shown instead of unreadable text (#21363, #21362, #21467).
- [ ] **Actions on a file in the file tree.** A menu on a file tree row copies its path, opens it in a new tab or shows it in the file manager (#43360, #57771, #63576).
- [ ] **Save a file from the app.** A file from the file panel or a file the agent made can be saved to a chosen folder (#33827, #43833).
- [ ] **Drag a file out of the app.** A file shown in the app can be dragged into the file manager or another app (#37768, #38096).
- [ ] **Reopen a closed editor tab.** A shortcut reopens the editor tab that was closed last (#15207).
- [ ] **Back and forward between views.** Buttons or shortcuts go back to the previous view and forward again (#27430).
- [ ] **Hide unused navigation entries.** Views that are not used can be hidden from the sidebar (#45136).
- [ ] **Chat width on wide screens.** A setting makes the chat column wider than today's fixed width (#11594).

#### Git, pull requests and schedules

- [ ] **Review the diff of a local commit.** Choosing a commit in the git history shows its diff; today it shows only the subject, hash, author and parents (#19941).
- [ ] **Linked issues beside a pull request.** A pull request shows the issues it closes or mentions, with a link to each (#38282, #38294).
- [ ] **Pace on the usage limits.** A limit bar shows whether the usage is ahead of or behind an even pace until the reset (#14477, #38789).
- [ ] **Examples for scheduled tasks.** An empty list of schedules offers a few example tasks to start from (#53221).
- [ ] **Choose the search engine of the browser view.** The browser view searches with a search engine chosen in Settings; today it always uses DuckDuckGo (#17688).
- [ ] **Duplicate a browser tab.** A browser tab can be duplicated (#29681).

### Ideas from Herdr (to verify whether we want to add)

Ideas from the commits of Herdr (herdrdev/herdr, herdrdev/herdr-core and herdrdev/herdr-app) from 2026-09-24 to 2026-12-24. This section is only for a decision by Piotr: do not implement any item of it unless Piotr decides that we want it. It is separate from the T3 Code sections above.

- [ ] **The Herdr panel also sees the new Herdr.** To verify: whether we want to add. The Herdr panel looks only for the `herdr` command, while the new Herdr app installs `herdr-core` and `hc`.
- [ ] **Pane state reported by the program through OSC 7501.** To verify: whether we want to add. A program in a pane reports its own working, waiting or done state with an escape sequence, beside the screen reading and the agent hooks.
- [ ] **Do not hand the app's own variables to panes.** To verify: whether we want to add. A pane starts with the environment of the app, which can carry variables of the program that started the app; such variables could be removed for panes.
- [ ] **Copy on select in a terminal.** To verify: whether we want to add. An optional setting copies the selected terminal text as soon as it is selected.
- [ ] **Terminal display settings.** To verify: whether we want to add. Ligatures, line height, scroll speed and the weight of terminal text can be set; today only the text size is shared with terminals.
- [ ] **File paths in terminal output open in the editor.** To verify: whether we want to add. A path with a line number in a terminal pane opens that file at the line; today a terminal opens only web links.
- [ ] **Show when a remote client uses a pane.** To verify: whether we want to add. A pane shows when a phone or browser of the remote view or a guest is looking at it or sending to it.
- [ ] **More than one prefix key.** To verify: whether we want to add. The prefix of the pane shortcuts (Ctrl+B today) can get a second key.
- [ ] **Move panes by dragging.** To verify: whether we want to add. A pane can be dragged by a grip to another place in the layout, with a preview of where it lands.
- [ ] **Resize panes from the keyboard.** To verify: whether we want to add. A shortcut changes the size of the focused pane; today splits are resized by dragging.
