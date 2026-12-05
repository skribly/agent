# Done

Finished work that has left `.docs/TODO.md`, newest first, one dated line each. Generated with the roadmap; do not edit.

## Local tasks

- 2026-12-01 **Production errors to a fix proposal.** From a grouped production error the Agent opens the suspected commit range and writes the cause and a proposed fix as a draft pull request; nothing merges without review.
- 2026-12-01 **Switch the model or the agent inside a session.** Change the model, or hand the conversation from one agent to another (Claude Code to Codex), and keep the same thread; today a hand-off goes through `STATE.md` or a pipeline and always starts a new session.
- 2026-12-01 **Permission modes per session.** Four modes per session (supervised, accept edits, auto with the agent's own review, full access) with a shortcut and a default per project, and auto shown as unavailable where the agent's own settings turn it off; today there are the agent guard's command groups and, in chat, only `acceptEdits` or `plan`.
- 2026-12-01 **A managed policy.** A policy file that caps the permission modes and other agent settings for every project on the machine or in a team; the agent guard has no such cap today.
- 2026-12-01 **Steer a follow-up into a running turn.** A message can be injected into the current turn when the agent supports it, so you can correct course without aborting the answer; the existing chat queue still waits for the turn to finish when steer is off or unsupported.
- 2026-12-01 **Context limits in view.** An auto-compact threshold in tokens, a Compact button on a large idle session, and a notice with the reset time when the agent hits a usage limit; today `/compact` is only a command.
- 2026-12-01 **Subagent approvals in the parent session.** An approval a subagent asks for shows in the main agent's pane or chat, with the subagent's name.
- 2026-12-01 **Pin and snooze a session.** Pin a session to the top, or snooze it until a time or for good, so parked work leaves the list of sessions that need attention.
- 2026-12-01 **The agent's own task list in the session details.** Show the list an agent keeps while it works (Claude Code's todo tool) beside the subagents and the context.
- 2026-12-01 **Draw on an image before sending.** Mark an attached image or a preview-browser screenshot with a pen, arrows and boxes before it goes to the agent.
- 2026-12-01 **Events for outside agents over MCP.** `skribly mcp` streams milestones (a turn ended, an agent waits for the person, a pull request changed), so an outside agent does not have to poll `skribly_wait_agent`; over stdio, with no server.
- 2026-12-01 **Update an agent's CLI from its status.** Show that a newer version of an agent's CLI exists next to its status, with a button that runs the agent's own update command after a confirmation; the version check obeys the network switch.
- 2026-12-01 **Ask before reading an agent's files.** Ask once per agent before the usage board, the cost estimate or the session list first reads its history files, and show each answer on the privacy page.
- 2026-12-01 **Pull requests inside the app.** Review, merge, check out, auto-merge, saved views, stacked pull requests (merge or rebase the stack), revert and review guides; today the Agent runs `gh pr view` and `gh pr create` and builds a link to a new merge request.
- 2026-12-01 **Issues inside the app.** Browse, open and comment on the project's issues in the code view (GitHub through `gh`; Linear or Jira later, when a tracker is already connected), and link one to a chat session of the same project.
- 2026-12-01 **Watch a pull request from a session.** Poll the pull request while the app is open (no webhooks) and stop on merge, close, or a quiet streak.
- 2026-12-01 **Commit and pull request text from a model, on request.** An optional model-written commit message, pull request title and description; the commit suggestion without a model stays the default.
- 2026-12-01 **Publish a repository.** Create the remote repository of a local project on the person's forge and set it as `origin`, after a confirmation.
- 2026-12-01 **Projects with several repositories.** One project spans several repositories, and its changes are grouped by repository with a picker.
- 2026-12-01 **Questions to a person in a pipeline.** A step asks the person with described choices, an optional required reason and links, records who answered and when, and can withdraw a question that no longer matters; waiting questions are listed in one place.
- 2026-12-01 **Concurrency pools.** Named pools cap how many steps or runs work at once (for example four builds) and queue the rest in order, as an extension of the start queue.
- 2026-12-01 **Runs linked to a task or a pull request.** A run carries tags and a subject (a task, a pull request or a session), so it can be found from them.
- 2026-12-01 **Scheduled runs and triggers.** Start an agent, a pipeline or a task stage at a set time, or when a new issue or pull request appears, only while the app is open, so the light rule holds; no webhooks, since they need a server.
- 2026-12-01 **HTML preview.** Show an HTML file, or HTML an agent writes, as a rendered page in a sandboxed preview that runs no script unless the person allows it.
- 2026-12-01 **Rewind a session from a chosen message.** Restore that prompt to the composer and drop later turns; optionally restore the worktree files to the checkpoint from before that message, only when no other session uses that tree.
- 2026-12-01 **Stash a draft.** Save the current prompt and its attachments and restore them later, so a half-written message is not lost when you switch sessions.
- 2026-12-01 **Cite a span of an answer in the next prompt.** Select text in a reply and attach it as a quote with an optional comment, so the agent sees exactly which passage you mean.
- 2026-12-01 **Keep a goal across turns.** A goal stays on the session until it is met, paused or cleared, so the agent continues the same target after each answer instead of being told again.
- 2026-12-01 **A large paste becomes a file.** Pasting a large block attaches a text file instead of bloating the prompt; a shortcut still pastes inline when you want that.
- 2026-12-01 **Fork a session from a chosen message.** Open a new session that keeps the earlier context, so you can try another approach without rewriting the thread.
- 2026-11-17 **Five more workflow features.** Tokens per task and limits, stage buttons, drafts, recent work with a start queue, and the worktree pool.
- 2026-11-17 **Batch fetch and estimate.** Fetch, or fetch and estimate, several tasks at once from the assigned list, through the background start queue.
- 2026-11-17 **Archive, reset, restore, purge.** Keep the in-progress list short: archive a finished task, reset or restore its folder, purge it for good.
- 2026-11-17 **Status from merges.** Set the task's stage by itself when its branch is merged, so nobody clicks it by hand.
- 2026-11-17 **Merge request links for GitLab.** The same merge request link and draft for GitLab as for GitHub.
- 2026-11-17 **Sessions bound to a task.** Each session belongs to a task; resume today's session or start fresh from the task's state file, whichever is cheaper.
- 2026-11-17 **Prepared copies.** A new worktree gets its dependencies installed and its env files copied, so it runs at once.
- 2026-11-17 **Automation levels per project.** Per project: commit, push and merge without asking, ask first, or never; shown on the project and respected by every agent.
- 2026-11-17 **One "Waiting for you" list.** Every agent and task that waits for the person in one clickable list that clears itself.
- 2026-11-17 **Next asking agent and a change preview.** A key that jumps to the next agent that asks, and the changes of a pane shown beside it.
- 2026-11-17 **Terminals that survive a restart.** Running agents keep running when the app restarts or updates, and reattach.
- 2026-11-17 **Other models through OpenCode.** Set up an OpenAI-compatible provider for OpenCode from Settings.
- 2026-11-17 **System certificates.** Trust the system certificate store, so trackers behind a company VPN work.
- 2026-11-17 **Small ones.** Edit the text of a custom task later; own labels with a filter; WSL support on Windows.
- 2026-11-17 **Labels, beautiful and your own.** Kit-styled labels (badge look, readable in every theme, 3:1 contrast checked) on tasks, the TODO and pipeline cards; add your own label with a name and a colour from a palette of kit tones (or a custom colour that the app checks for contrast), rename, recolour and delete it; put labels on a task or a TODO item from its card, its context menu and the command palette; filter and group the task list and the TODO by label; labels saved per project and exported with the project's settings; Polish and English.
- 2026-11-14 **The review page.** Reviewed marks and line notes sent to the agent.
- 2026-11-14 **Approvals from the pane.** Answer approvals from the pane and from the notification.
- 2026-11-14 **The command guard.** Dangerous-command approval and permission presets, off by default.
- 2026-11-14 **Notes and attachments.** Binding notes for the agent and attachments in the task folder.
- 2026-11-14 **Tracker watching.** Tracker change watching, and only what is new for the agent.
- 2026-11-14 **Cost next to token use.** A dated price table, cost on the board, chart, dashboard, toolbar and tray, and Settings → Cost (branch `feat/usage-cost`).
