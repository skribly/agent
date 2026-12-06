# Skribly Agent: TODO

The desktop workbench for AI coding agents. Repository `skribly/agent`, an app repository.

Generated on 2026-12-05 from the Skribly roadmap. Everything above "Local tasks" is generated and replaced on the next run. Finished work is listed in `.docs/archive/DONE.md`.

## State

- Skribly Agent 1.1.0 was released on 2026-12-05 for macOS, Windows and Linux, and the repository is public under the MIT licence: About and authors, MIT notices, the public update feed and self-update, the release workflow, prompt suggestions and the plugin manifest (about 2,100 tests).
- Extending the Agent with your own features comes next.
- Progress, estimated: 64% (83 of 129 tasks done: plan 32 of 47, local 51 of 82; every task counts as one).

## Next

- [ ] **Local folder names.**
- [ ] **Run the first release train 0.3.**
- [ ] **The Agent installs `@skribly/core` and `@skribly/ui` 0.3.0.**
- [ ] **Releases only from tags, to the public home, with the right update feed.**
- [ ] **A tag on the public repository builds and publishes every installer.**
- [ ] **Auto-update proven on every system.**
- [ ] **Old installs find the new home.**
- [ ] **The "Extend the Agent" tab.**
- [ ] **Review and enable.**
- [ ] **Extension profiles.**
- [ ] **Deeper changes through a fork path.**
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

### Skills

- [ ] **Skill report next to the diff.** Show the audit or review report of a skill beside the diff in the review view, with its rules and lines, once agent-skills writes a findings file with a fixed format (path, rule, file, line); today no skill writes one, so the Agent would have to invent a second format.

### Plugin sandbox

- [ ] **OS sandbox on Windows.** Plugin code runs (the approved test and node runs of a build, the review page's tests) get the macOS profile or bubblewrap, but Windows has no built-in equivalent, so they still only ask and run with the person's rights; try an AppContainer (low-box token with only the plugin folder granted) or Windows Sandbox (`.wsb` with the folder mapped, Pro and Enterprise only) and keep "ask" with the warning wherever neither is there.

### Moved into the release package

The "Extend the Agent" items and the requests of 2026-11-15 (language select in the built app, sidebar fold button, label colour picker, everything configurable) are tasks of the public release package now; see "Next".

### Left out on purpose

The login bypass for screenshots (risky), the dictation command bar and voice input (a dedicated dictation tool does it better), the same task in several projects (niche).

### Testing and errors through the Agent (2026-11-20)

- [ ] **End-to-end tests from an issue.** For an issue, the Agent drafts Playwright tests from its acceptance criteria, runs them in a worktree and attaches the result with screenshots and steps as evidence; a person decides what is merged.
- [ ] **Visual regression after a deploy.** Screenshots of a site's key pages before and after a release, compared with a tolerance; the report shows only the areas that changed.
- [ ] **One MCP entry for every session.** The Agent sets up the Skribly MCP server for every agent session it starts, so each coding agent sees the same tools.

### Sessions, ideas from T3 Code (2026-11-28)

- [ ] **Messages while the agent works in chat.** A message sent during a chat turn waits until the agent's current tool calls finish instead of aborting the running answer (`chatSend` in `src/main/services/chat.ts`); a terminal pane already allows it.
- [ ] **Small chat helpers.** Attach a whole folder, open a `.md` file from the file tree as a rendered preview, and copy a table from an answer as text, an image or HTML.

### Agents and the machine, ideas from T3 Code (2026-11-28)

- [ ] **Low disk and machine load, also for agents.** Warn when the disk runs short as well as the memory, and tell running agents the machine's load (through MCP or the prompt context), so they can skip a full build while it is busy.

### Git and pull requests, ideas from T3 Code (2026-11-28)

- [ ] **The diff of one turn.** Show only what the agent changed in its last answer, next to the uncommitted and the merge-request scopes of the review page.

### Pipelines, ideas from T3 Code workflows (2026-11-28)

- [ ] **Pipelines resume after a restart.** Store the result of every finished step, so a pipeline stopped by a crash or a closed app goes on from the step that did not finish; a failed step pauses the run until the person resumes it.

### To look at, ideas from T3 Code (2026-11-28)

### Composer and sessions, more ideas from T3 Code (2026-11-28)

Ideas taken from the open-source T3 Code project (https://t3.codes/, MIT) that were not already on this list. Voice input stays left out on purpose.

- [ ] **Steer a follow-up into a running turn.** A message can be injected into the current turn when the agent supports it, so you can correct course without aborting the answer; the existing chat queue still waits for the turn to finish when steer is off or unsupported.
- [x] **Start a fresh provider session in the same thread.** Earlier messages and diffs stay visible above a divider, and the agent begins a new context, so a long thread can reset without losing the record.
- [ ] **Scratch sessions without a project.** Start a thread that is not tied to a folder, then attach a project later if the work needs one.
- [ ] **Start a fresh provider session in the same thread.** Earlier messages and diffs stay visible above a divider, and the agent begins a new context, so a long thread can reset without losing the record.
- [x] **Scratch sessions without a project.** Start a thread that is not tied to a folder, then attach a project later if the work needs one.
- [ ] **A side chat on a session.** A short parallel chat beside the main thread, for a question that should not mix into the main history.
- [x] **Settle or archive a session.** Mark finished work as settled (it leaves the attention list) or archive it; this is distinct from a snooze, which comes back by itself. Settled with its own badge; archiving stays closing the session, whose history the agent keeps.
- [x] **A side chat on a session.** A short parallel chat beside the main thread, for a question that should not mix into the main history.
- [ ] **Settle or archive a session.** Mark finished work as settled (it leaves the attention list) or archive it; this is distinct from a snooze, which comes back by itself.
- [ ] **Suggest the next prompt after a turn, on request.** An optional suggestion in the empty composer, written by a cheap text model or the same agent, never sent by itself.
- [ ] **Settle or archive a session.** Mark finished work as settled (it leaves the attention list) or archive it; this is distinct from a snooze, which comes back by itself.
- [x] **Suggest the next prompt after a turn, on request.** An optional suggestion in the empty composer, written by a cheap text model or the same agent, never sent by itself.
- [ ] **Mention a session, a pull request or a model in the composer.** Type `@` or `#` to attach a chip for another thread, a pull request or a model to delegate to, so the agent can read them without leaving the draft.
- [x] **A portable hand-off when the agent changes.** When the model or agent is switched mid-thread, write a short summary the next agent can actually use, so the hand-off is more than a new empty session.
- [ ] **Mention a session, a pull request or a model in the composer.** Type `@` or `#` to attach a chip for another thread, a pull request or a model to delegate to, so the agent can read them without leaving the draft. Sessions and pull requests are done; a model to delegate to is not built yet.
- [x] **Mention a session, a pull request or a model in the composer.** Type `@` or `#` to attach a chip for another thread, a pull request or a model to delegate to, so the agent can read them without leaving the draft. Sessions and pull requests are done; a model to delegate to is not built yet.
- [ ] **A portable hand-off when the agent changes.** When the model or agent is switched mid-thread, write a short summary the next agent can actually use, so the hand-off is more than a new empty session.

### Source control and the workspace, more ideas from T3 Code (2026-11-28)

- [x] **One button to commit, push and open a pull request.** From a session, after a confirmation, so the last step of a thread is not a dance across the changes panel.
- [ ] **Watch a pull request from a session.** While the app is open, poll checks and new comments and wake the session when something needs a person or the agent; stop on merge, close, or after a quiet streak. No webhooks.
- [x] **Draft and amend a pull request.** Create the first pull request as a draft, and later update its title, body or head from the panel after new commits are pushed.
- [ ] **Pull requests on GitLab too.** After the GitHub panel, talk to GitLab through `glab` the same way, so a project whose origin is not on GitHub is not left out.
- [ ] **Issues inside the app.** Browse, open and comment on the project's issues (and later Linear or Jira when a tracker is already connected), and link one to the current session.
- [ ] **An agent-written review tour, on request.** Besides a checked-in or default review guide, ask an agent to write a short ordered tour of the pull request, with spots to look at closely, and show it on the pull request without merging anything.
- [x] **Attach a file when answering an approval.** When the agent asks a question, attach a file or an image with the answer, so a yes or no can come with evidence.
- [x] **An agent-written review tour, on request.** Besides a checked-in or default review guide, ask an agent to write a short ordered tour of the pull request, with spots to look at closely, and show it on the pull request without merging anything.
- [ ] **Attach a file when answering an approval.** When the agent asks a question, attach a file or an image with the answer, so a yes or no can come with evidence.
- [ ] **Capture a window with its on-screen text.** A snapshot of a desktop window plus the text the system can already read from it, attached to the draft, so the agent can see a UI you cannot paste.
- [x] **Checked-in settle and dev actions.** A project file (or the existing project config) can name scripts that run when a worktree is created or a session is settled, so setup and tidy-up are the same for everyone on the repo. Done as `.skribly/actions.json` (`setup`, `settle` on worktree release), run only after the person trusts the exact commands.
- [ ] **Import a session from an agent's own history.** After the existing consent, offer to open an existing Claude Code, Codex or similar session in the app instead of only listing it.
- [ ] **Checked-in settle and dev actions.** A project file (or the existing project config) can name scripts that run when a worktree is created or a session is settled, so setup and tidy-up are the same for everyone on the repo.
- [x] **Import a session from an agent's own history.** After the existing consent, offer to open an existing Claude Code, Codex or similar session in the app instead of only listing it.
- [ ] **A cheap or local model for short text.** An optional OpenAI-compatible endpoint for thread titles and similar short text, so a frontier agent is not spent on naming.
- [x] **A cheap or local model for short text.** An optional OpenAI-compatible endpoint for thread titles and similar short text, so a frontier agent is not spent on naming. Chat titles use it; other short text can follow.
- [ ] **Remote control while the app is open.** A phone or browser on the local network (or a tunnel the person already hosts) can view a session, send and approve, only while the desktop app stays awake; no Skribly cloud relay and no T3 Connect.
- [ ] **Share a thread with a guest, locally.** A link on the local network lets a teammate follow one session in their browser and propose a message; you send or dismiss each one. The share lasts only while the app is open.
- [x] **A quiet activity view.** A single log of tool calls, and a switch that hides the work log so only the conversation stays on screen.
