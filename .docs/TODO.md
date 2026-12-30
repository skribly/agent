# Skribly Agent: TODO

The desktop workbench for AI coding agents. Repository `skribly/agent`, an app repository.

Generated on 2026-12-27 from the Skribly roadmap. Everything above "Local tasks" is generated and replaced on the next run. Finished work is listed in `.docs/archive/DONE.md`.

## State

- Skribly Agent 1.2.0 was released on 2026-12-05 for macOS, Windows and Linux: extensions built from a description, the one-command install, Homebrew and Scoop. The repository is public under the MIT licence since 1.1.0.
- Skribly Agent 1.3.0 was released on 2026-12-27: the state of agents from their own hooks, sessions in their own windows, agents of the ACP registry, keys kept out of chats, and a view for a phone on the local network.
- Progress, estimated: 84% (184 of 220 tasks done: plan 47 of 57, local 137 of 163; every task counts as one).

## Next

- [ ] **Local folder names.**
- [ ] **Run the first release train 0.3.**
- [ ] **The Agent installs `@skribly/core` and `@skribly/ui` 0.3.0.**
- [ ] **A tag on the public repository builds and publishes every installer.**
- [ ] **Auto-update proven on every system.**
- [ ] **Old installs find the new home.**
- [ ] **Review and enable.**
- [ ] **Extension safety and cost.**
- [ ] **The whole Agent tested.**
- [ ] **Community files of both repositories.**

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

### ACP, what is left after the transport

### Skills

### Plugin sandbox

- [ ] **OS sandbox on Windows.** Plugin code runs (the approved test and node runs of a build, the review page's tests) get the macOS profile or bubblewrap, but Windows has no built-in equivalent, so they still only ask and run with the person's rights; try an AppContainer (low-box token with only the plugin folder granted) or Windows Sandbox (`.wsb` with the folder mapped, Pro and Enterprise only) and keep "ask" with the warning wherever neither is there.

### Moved into the release package

The "Extend the Agent" items and the requests of 2026-11-15 (language select in the built app, sidebar fold button, label colour picker, everything configurable) are tasks of the public release package now; see "Next".

### Left out on purpose

The login bypass for screenshots (risky), the dictation command bar and voice input (a dedicated dictation tool does it better), the same task in several projects (niche).

### Testing and errors through the Agent (2026-11-20)

- [ ] **One MCP entry for every session.** The Agent sets up the Skribly MCP server for every agent session it starts, so each coding agent sees the same tools.

### Sessions, ideas from T3 Code (2026-11-28)

### Agents and the machine, ideas from T3 Code (2026-11-28)

### Git and pull requests, ideas from T3 Code (2026-11-28)

### Pipelines, ideas from T3 Code workflows (2026-11-28)

### To look at, ideas from T3 Code (2026-11-28)

### Composer and sessions, more ideas from T3 Code (2026-11-28)

Ideas taken from the open-source T3 Code project (https://t3.codes/, MIT) that were not already on this list. Voice input stays left out on purpose.

### Source control and the workspace, more ideas from T3 Code (2026-11-28)

### Hardening of the features from T3 Code (2026-12-06)

### Ideas from T3 Code (December 2026 review)

Ideas from the December 2026 commits of T3 Code (https://t3.codes/, MIT) that the Agent does not have yet.

- [ ] **Expand a skill into the prompt with a colon.** To verify: typing `:` in the composer inserts the text of a local skill.

### Ideas from T3 Code (last 3 months review)

Ideas from the commits of T3 Code (https://t3.codes/, MIT) from 2026-09-24 to 2026-12-24 that the Agent does not have yet, checked against `develop`. They come after the December 2026 review above and do not repeat its items. The numbers are pull requests of pingdotgg/t3code.

#### Chat and composer

- [ ] **Reply to one earlier answer.** A reply action on an agent answer puts a "Replying to" bar above the composer that names the answer, and the sent message carries the quoted answer, so in a long chat it is clear which answer a message is about (#33124, #34181, #15703).
- [ ] **Reference another project from the composer.** The composer can attach the folder of another project, so the agent can read it (#44864).
- [ ] **Run a shell command from the chat.** A command typed in the chat composer runs in a terminal of the same folder, and its output is shown with the chat (#13060).
- [ ] **Show when the model or the effort changes.** The chat shows a small row where the model or the reasoning effort was switched (#28995).
- [ ] **Render Mermaid diagrams.** A Mermaid code block in a Markdown preview or a document is drawn as a diagram (#15067, #21472).

#### Sessions and search

- [ ] **Instructions for chat titles.** A setting adds your own instruction to how chat titles are written (#21882).
- [ ] **Labels on sessions.** A session can get a label, and the session list can be filtered by it (#29053).

#### Files and layout

- [ ] **Preview images and other files.** An image, PDF or similar file opened from the file tree is shown instead of unreadable text (#21363, #21362, #21467).
- [ ] **Save a file from the app.** A file from the file panel or a file the agent made can be saved to a chosen folder (#33827, #43833).
- [ ] **Drag a file out of the app.** A file shown in the app can be dragged into the file manager or another app (#37768, #38096).
- [ ] **Back and forward between views.** Buttons or shortcuts go back to the previous view and forward again (#27430).
- [ ] **Hide unused navigation entries.** Views that are not used can be hidden from the sidebar (#45136).
- [ ] **Chat width on wide screens.** A setting makes the chat column wider than today's fixed width (#11594).

#### Git, pull requests and schedules

### Ideas from T3 Code (six-month review)

Ideas from the six-month review of T3 Code (https://t3.codes/, MIT) on 2026-12-27 that the Agent does not have yet or has only in part, checked against `develop`. They come after the last 3 months review above and do not repeat its items or the December 2026 review.

#### Chat and composer

- [ ] **Edit a queued message.** A queued message can be opened in the composer, with its attachments, and changed before it is sent; today a queued message can be moved, sent now or removed, but not edited. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Render LaTeX formulas.** LaTeX math in an agent reply or a Markdown preview is drawn as a formula; today the Agent has no math rendering. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Preview attachments.** A file chip in a draft or a sent message opens a preview, for example highlighted code or JSON, rendered Markdown or CSV, audio playback, a ZIP listing or a PDF; today attachments are chips with the file name. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Put the path of any file that is too large into the draft.** When an attachment is over the size limit, its local path goes into the draft instead of refusing the file, also for files other than a pasted image; today only a pasted image that is too large inserts its path. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Bring a side-chat result into the main thread.** A result of a side chat can be added to the main thread, for example with an "Add to chat" action or by mentioning the side chat in the composer. Source: T3 Code, six-month review (2026-12-27).

#### Sessions and search

- [ ] **Archive a thread.** An archived thread leaves the sidebar and search, lives in an archive view and refuses new messages until it is unarchived; today archiving a session only closes it. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Start a session in the background.** A shortcut sends a new thread and at once opens another draft with the same settings, so the next prompt can be written while the first session starts. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Send the same prompt to several models.** Several models can be chosen for a new thread, and sending starts a separate thread and worktree for each model. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Drop files on a session row.** Files dragged from the computer onto a session row open that session and attach the files to its composer. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Order sessions by hand.** Sessions in the list can be dragged into a chosen order, and that order stays. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Search the message text of every session.** Session history can find a session by words in its messages, not only by title, folder, branch, project, agent or id; today only the open chat can be searched by its messages. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Offer a repair when a session's folder is missing.** Besides the warning, a session whose folder is missing offers to choose another folder, to continue without the project, or to check again after the folder is restored. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Move a thread to another project.** A thread that already belongs to a project can be moved to another project and keeps its conversation; today only a chat without a project can be attached to one. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Undo a session action for a few seconds.** After a session is unpinned, settled, snoozed or archived, a short Undo brings it back. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Archive a project.** A finished project can be archived so it leaves the project pickers, while its threads, settings and files stay, and it can be unarchived later. Source: T3 Code, six-month review (2026-12-27).

#### Browser and code

- [ ] **Find on page in the browser.** A find bar in a tab of the built-in browser searches the open page and steps through the matches. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Pick an element and annotate a page in the browser.** An element or a region of a page in the built-in browser can be picked or annotated and attached to the composer as context. Source: T3 Code, six-month review (2026-12-27).
- [ ] **Reopen a closed commit-diff tab as that commit.** Reopening the last closed tab opens a commit diff as the review page, because `reopenClosed` in `src/renderer/src/components/code/store.ts` handles a file, a diff and the history, and opens every other kind as the review. Source: T3 Code, six-month review (2026-12-27).

### Proposals from the six-month T3 Code review (2026-12-27)

Proposals of features that were found neither in the Agent nor in T3 Code during the six-month review on 2026-12-27. Piotr asked on 2026-12-27 to add them to this TODO.

- [x] **Warn when parallel sessions change the same files.** Shared conflict detector (`src/shared/parallel-conflicts.ts`, `test/parallel-conflicts.test.ts`) flags overlapping modified files across parallel sessions sharing a folder or worktree. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [ ] **Search session history by meaning.** Find an earlier conversation by a description of the problem, not only by an exact word; today session history searches titles and metadata. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [x] **Export one conversation to Markdown.** Secret-redacted conversation Markdown exporter (`src/shared/export-markdown.ts`, `test/export-markdown.test.ts`). Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [ ] **Bookmarks on messages in a long chat.** Mark an important answer and return to it later. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [ ] **Compare two sessions or models side by side.** Show the results of two sessions or two models next to each other. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [x] **Daily summary of agent work.** Daily outcome, token, and cost aggregator with PL/EN Markdown formatting (`src/shared/daily-summary.ts`, `test/daily-summary.test.ts`). Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [x] **Estimate the cost before a large prompt or a pipeline.** Pre-flight prompt and multi-step pipeline token/USD estimator with threshold warnings (`src/shared/cost-estimate.ts`, `test/cost-estimate.test.ts`). Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [ ] **Session timeline.** Show prompts, file changes, approvals and commits on one timeline, so it is clear when each happened. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [x] **Detect a command the agent retries with errors.** Sliding-window retry-loop detector for repeated failing shell commands (`src/shared/retry-loop.ts`, `test/retry-loop.test.ts`). Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [ ] **Compare any two commits or two turns.** Show the difference between two chosen commits or two chosen turns; today a diff is against the base or one turn. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [ ] **A note on a session about why something was done.** A short note on a session, visible later in the history; session labels are a separate item. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).
- [ ] **Remind about a session left without a snooze.** After a few days, remind about a session that was left unfinished and was not snoozed. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27).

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
