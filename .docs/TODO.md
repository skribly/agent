# Skribly Agent: TODO

The desktop workbench for AI coding agents. Repository `skribly/agent`, an app repository.

Generated on 2026-12-31 from the Skribly roadmap. Everything above "Local tasks" is generated and replaced on the next run. Finished work is listed in `.docs/archive/DONE.md`.

## State

- Skribly Agent 1.2.0 was released on 2026-12-05 for macOS, Windows and Linux: extensions built from a description, the one-command install, Homebrew and Scoop. The repository is public under the MIT licence since 1.1.0.
- Skribly Agent 1.3.0 was released on 2026-12-27: the state of agents from their own hooks, sessions in their own windows, agents of the ACP registry, keys kept out of chats, and a view for a phone on the local network.
- Progress, estimated: 85% (218 of 255 tasks done: plan 47 of 57, local 171 of 198; every task counts as one).

## Who can take what

| Who | Open tasks | Start with |
| --- | --- | --- |
| An agent alone | 21 | The Agent installs `@skribly/core` and `@skribly/ui` 0.3.0.<br>A tag on the public repository builds and publishes every installer.<br>Auto-update proven on every system. |
| An agent, then a person reads it | 1 | OS sandbox on Windows. |
| Any person | 11 | One MCP entry for every session.<br>The Herdr panel also sees the new Herdr.<br>Pane state reported by the program through OSC 7501. |
| The maintainer | 4 | Local folder names.<br>Run the first release train 0.3.<br>Release 1.4.0. |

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

- [ ] **OS sandbox on Windows.** Plugin code runs with the macOS profile or bubblewrap, but on Windows it still only asks and runs with the person's rights. Try an AppContainer (a low-box token with only the plugin folder granted) or Windows Sandbox (`.wsb` with the folder mapped, Pro and Enterprise only), and keep "ask" with the warning wherever neither is there. Who: agent; review by a person.

### Moved into the release package

The "Extend the Agent" items and the requests of 2026-11-15 (language select in the built app, sidebar fold button, label colour picker, everything configurable) are tasks of the public release package now; see "Next".

### Left out on purpose

The login bypass for screenshots (risky), the dictation command bar and voice input (a dedicated dictation tool does it better), the same task in several projects (niche).

### Testing and errors through the Agent (2026-11-20)

- [ ] **One MCP entry for every session.** Built behind Settings → Experimental (`experimental.sessionMcp`, off at first) for the agents that take a server for one session and for every ACP agent. Left: try it with real agents and decide whether it is on by default. Who: person.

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

- [ ] **Expand a skill into the prompt with a colon.** Typing `:` in the composer inserts the text of a local skill. The rules are in `src/shared/skill-colon-expand.ts` with tests; left: the list in the composer. Who: agent.

### Ideas from T3 Code (last 3 months review)

Ideas from the commits of T3 Code (https://t3.codes/, MIT) from 2026-09-24 to 2026-12-24 that the Agent does not have yet, checked against `develop`. They come after the December 2026 review above and do not repeat its items. The numbers are pull requests of pingdotgg/t3code.

#### Chat and composer

#### Sessions and search

#### Files and layout

#### Git, pull requests and schedules

### Ideas from T3 Code (six-month review)

Ideas from the six-month review of T3 Code (https://t3.codes/, MIT) on 2026-12-27 that the Agent does not have yet or has only in part, checked against `develop`. They come after the last 3 months review above and do not repeat its items or the December 2026 review.

#### Chat and composer

#### Sessions and search

#### Browser and code

### Proposals from the six-month T3 Code review (2026-12-27)

Proposals of features that were found neither in the Agent nor in T3 Code during the six-month review on 2026-12-27. Piotr asked on 2026-12-27 to add them to this TODO.

- [ ] **Warn when parallel sessions change the same files.** When two sessions in the same folder or worktree change the same files, show that before the changes conflict. The check is in `src/shared/parallel-conflicts.ts` with tests; left: feed it with the files of real sessions and show the warning. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27). Who: agent.
- [ ] **Search session history by meaning.** Find an earlier conversation by a description of the problem; today the history finds words in the messages. `src/shared/session-search.ts` compares spelling, not meaning, and nothing calls it. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27). Who: agent.
- [ ] **Compare two sessions or models side by side.** Show the results of two sessions or two models next to each other. The comparison is in `src/shared/session-compare.ts` with tests; left: the data of real sessions and the view. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27). Who: agent.
- [ ] **Daily summary of agent work.** One list of what finished, what is waiting, what failed and how many tokens were used. The summary is in `src/shared/daily-summary.ts` with tests; left: the data of real sessions and the view. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27). Who: agent.
- [ ] **Estimate the cost before a large prompt or a pipeline.** Show an estimate before a large prompt is sent or a pipeline starts. The arithmetic is in `src/shared/cost-estimate.ts` with tests; left: the price table of the app and the notice before sending. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27). Who: agent.
- [ ] **Session timeline.** Show prompts, file changes, approvals and commits on one timeline. The order and the filters are in `src/shared/session-timeline.ts` with tests; left: the data of real sessions and the view. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27). Who: agent.
- [ ] **Detect a command the agent retries with errors.** When the agent runs the same command several times and it fails, offer to stop. The check is in `src/shared/retry-loop.ts` with tests; left: feed it with the commands of real sessions and show the offer. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27). Who: agent.
- [ ] **Compare any two commits or two turns.** Show the difference between two chosen commits or two chosen turns. The range is worked out in `src/shared/compare-range.ts` with tests; left: the choice and the view. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27). Who: agent.
- [ ] **Remind about a session left without a snooze.** After a few days, remind about a session that was left unfinished and was not snoozed. The rule is in `src/shared/session-stale-reminder.ts` with tests; left: the reminder in the app. Source: Grok Bot proposal, six-month T3 Code review (2026-12-27). Who: agent.

### Harness of several agents (2026-12-31)

- [ ] **Connect the harness to real sessions.** `src/main/services/harness-*.ts` (sessions, conflicts, budget, handoffs, digest) has tests, but `src/main/index.ts` does not start it and no real session reports to it. Its channels also bypass `src/main/ipc.ts` and the event bridge of the preload, so the renderer would not reach them. Who: agent.
- [ ] **Count the daily budget and the digest of the harness per day.** Both add up every session since the app started, whatever day is asked for. Fix it before the parts are shown. Who: agent.
- [ ] **Show the harness in the status bar.** The components are in `src/renderer/src/components/` (HarnessStatusBar, HarnessHealthPill, HarnessBudgetBanner, HandoffQueueBar, HarnessDigestCard) without styles. They wait for the two tasks above, because without real data they showed a fixed $0.00. Who: agent.

### Open pull requests (2026-12-31)

- [ ] **Release 1.4.0.** Pull request #714 is held: the end-to-end run fails on macOS and Windows. After that come the tag and the release. Who: person (the owner).
- [ ] **Close three pull requests that repeat finished features.** #706, #707 and #708 bring second versions of features that are already on `develop`, with other rules. Who: person (the owner).

### Ideas from Herdr (to verify whether we want to add)

Ideas from the commits of Herdr (herdrdev/herdr, herdrdev/herdr-core and herdrdev/herdr-app) from 2026-09-24 to 2026-12-24. This section is only for a decision by Piotr: do not implement any item of it unless Piotr decides that we want it. It is separate from the T3 Code sections above.

- [ ] **The Herdr panel also sees the new Herdr.** To verify: whether we want to add. The Herdr panel looks only for the `herdr` command, while the new Herdr app installs `herdr-core` and `hc`. Who: person.
- [ ] **Pane state reported by the program through OSC 7501.** To verify: whether we want to add. A program in a pane reports its own working, waiting or done state with an escape sequence, beside the screen reading and the agent hooks. Who: person.
- [ ] **Do not hand the app's own variables to panes.** To verify: whether we want to add. A pane starts with the environment of the app, which can carry variables of the program that started the app; such variables could be removed for panes. Who: person.
- [ ] **Copy on select in a terminal.** To verify: whether we want to add. An optional setting copies the selected terminal text as soon as it is selected. Who: person.
- [ ] **Terminal display settings.** To verify: whether we want to add. Ligatures, line height, scroll speed and the weight of terminal text can be set; today only the text size is shared with terminals. Who: person.
- [ ] **File paths in terminal output open in the editor.** To verify: whether we want to add. A path with a line number in a terminal pane opens that file at the line; today a terminal opens only web links. Who: person.
- [ ] **Show when a remote client uses a pane.** To verify: whether we want to add. A pane shows when a phone or browser of the remote view or a guest is looking at it or sending to it. Who: person.
- [ ] **More than one prefix key.** To verify: whether we want to add. The prefix of the pane shortcuts (Ctrl+B today) can get a second key. Who: person.
- [ ] **Move panes by dragging.** To verify: whether we want to add. A pane can be dragged by a grip to another place in the layout, with a preview of where it lands. Who: person.
- [ ] **Resize panes from the keyboard.** To verify: whether we want to add. A shortcut changes the size of the focused pane; today splits are resized by dragging. Who: person.

### Where the work stopped on 31 December 2026

- [ ] **One button that stops every agent.** Branch `feat/stop-every-agent` at `ac293110`: the code, the texts in eleven languages, the guide, the changelog, the unit tests and the browser test are written, and the screens were looked at at 1280 and 390 px; #755 and #759 go first; left: run `npm run check` (the last run stopped at the format of `App.tsx`, which is repaired since), then `npm run test:e2e -- session-warnings harness-status`, then open the pull request. Who: agent.
- [ ] **Warn that two worktrees will conflict before anybody merges them.** Branch `feat/worktree-conflicts` at `e91822fb`: everything is written, 141 related unit tests, types, lint and format pass, and the screens were looked at; left: run `npm run check`, then `npm run test:e2e -- worktree-conflicts worktree-actions`, then open the pull request. Who: agent.
- [ ] **Steps of a pipeline that run together do not write over each other.** Branch `feat/pipeline-shared-files` at `8b6d5889`: the note with the button that orders the steps and the warning while they run are written, related unit tests, types, lint and format pass, and the screens were looked at; #759 goes first; left: run `npm run check`, then `npm run test:e2e -- pipeline-files session-warnings`, then open the pull request. A worktree of its own for each step is not built and needs a decision: changes of the earlier step are not committed, so somebody has to say whether the app merges the work back. Who: agent; the decision by a person.
- [ ] **Screenshots in Polish too.** Branch `feat/polish-screenshots` at `ec6f642d`: the script takes both languages, 40 Polish pictures are committed, a covered title in the Code view is repaired, and lint and format pass; left: run `npm run check`, then open the pull request; after the merge the Polish pages of the documentation can use the files with the ending `-pl`. Who: agent.
- [ ] **Remind about a session left without a snooze.** Not started. Note: `src/shared/session-stale-reminder.ts` has a status type nothing else uses and no caller, so build on `services/session-settle.ts`: a setting for the number of days, open, snooze and settle in the reminder, and no reminder for a session that is pinned, snoozed, settled or working. Who: agent.
- [ ] **Search session history by meaning.** Not started: it needs a decision first about a local embedding model, an index on disk, the consent for it and the new dependency (an ADR). Who: person.

### Proposals of 31 December 2026

- [ ] **A terminal knows its own conversation from the start.** The app guesses which conversation file belongs to a Claude Code terminal (the newest one in the folder), so two terminals in one folder can swap conversations and costs after a restart. Give the conversation its number at the start with `--session-id`; the guess stays only for a conversation begun later with `/clear` and for Codex. Who: agent.
- [ ] **Warn that two worktrees will conflict before anybody merges them.** The Worktrees view does not compare branches with each other. While it is open, ask `git merge-tree --write-tree` (git 2.38 or newer, changes nothing on disk) and show the files of a pair that conflicts, with a way to both sessions. Who: agent.
- [ ] **One button that stops every agent.** In the panel of today's work and in the command palette, with a question that lists the agents. It ends only the running turns; sessions stay open and files stay as they are. It uses `interruptPane` and `cancelAcpTurn`. Who: agent.
- [ ] **Steps of a pipeline that run together do not write over each other.** Steps of one stage share the project folder. Connect them to the warning the chats have, warn while a pipeline is made with two writing steps in one stage, then offer a worktree for each. Who: agent.
- [ ] **Text in a terminal does not touch the edge of its panel.** `.term-host` and `.diff-note-line-glyph` in `app.css` hold a padding the browser cannot read, so there is none. Repair it and check that the terminal still counts its columns and rows. Who: agent.
- [ ] **A portable Windows build does not install a second copy.** The updater downloads and runs the normal installer on every Windows, also for the portable version that Scoop installs. When `PORTABLE_EXECUTABLE_FILE` is set, only say that a new version is out and show `scoop update skribly-agent` or the download. Who: agent.
- [ ] **Help in the menu leads to help.skribly.pl.** No screen links the help centre. Add "Help" with the topic of the Agent. Who: agent.
- [ ] **Screenshots in Polish too.** The Polish pages of docs.skribly.pl show English screens. Let the screenshot script write both languages, the Polish files with the ending `-pl`. Who: agent.

### By hand, beside the proposals of 31 December 2026

- [ ] **Try the conversation number with a real Claude Code.** Two terminals in one folder, a restart, and a conversation in which nothing was written yet. Who: person.
- [ ] **Look at the terminal padding on macOS and Windows.** The width of the scrollbar differs there. Who: person.
- [ ] **Say in the notes of 1.4.0 how a Scoop installation updates.** Version 1.3.0 from Scoop still installs a second copy when 1.4.0 comes out: ask those people to run `scoop update skribly-agent` or to switch automatic updates off first. Who: person.
- [ ] **Read the readers of sessions and costs before the next release (#755, #759).** `src/main/services/cost.ts`, `harness.ts`, `session-watch.ts`, `native-sessions.ts` and `cancelAcpTurn` in `acp/panes.ts`; try #759 with a real Claude Code and a real Codex. When all are merged, run `node scripts/knowledge.mjs` once. Who: person.
- [ ] **Read what reads the session files for the day view (#763).** The app reads them only after the person allowed it. Who: person.
- [ ] **Try on real machines.** A portable build on Windows (#762), a terminal that knows its conversation with a real Claude Code (#764, after #759), the space around the terminal text on macOS and Windows (#761). Who: person.
- [ ] **Merge #762 before the release of 1.4.0.** The release notes tell people with Scoop to run `scoop update skribly-agent`, because 1.3.0 still installs a second copy. Who: person.
- [ ] **Should "Stop every agent" stop pipelines too?** Today it leaves them running and says so. Who: person.
- [ ] **Should each step of a pipeline get its own worktree?** And who merges the work back. Not built until decided. Who: person.
