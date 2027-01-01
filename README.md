<p align="center">
  <img src="assets/logo.svg" alt="Skribly Agent" width="84">
</p>

<h1 align="center">Skribly Agent</h1>

<p align="center"><strong>An IDE built around AI agents, not around files.</strong></p>

<p align="center"><a href="https://skribly.pl">skribly.pl</a></p>

<p align="center">
  <img src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white" alt="Electron 45">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white" alt="TypeScript 7">
  <img src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white" alt="Vite 8">
  <img src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-14171D" alt="macOS, Windows, Linux">
  <img src="https://img.shields.io/badge/telemetry-none-16A34A" alt="No telemetry">
  <img src="https://img.shields.io/badge/status-in%20active%20development-B45309" alt="Status: in active development">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#part-of-the-skribly-ecosystem">Ecosystem</a> ·
  <a href="#development">Development</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="#authors">Authors</a>
</p>

**Skribly Agent** (the _Skribly Agent_ desktop app) puts Claude Code, Codex, Cursor Agent, Gemini and nine more side by side like in a terminal multiplexer, with tracker tasks, git, pipelines, skills, audits and a preview browser in one window. It replaces five terminals, task descriptions copy-pasted from Jira into a chat and one agent's output pasted into another — and it never adds a `Co-Authored-By` trailer nobody asked for. Everything runs locally, on macOS, Windows and Linux.

<p align="center">
  <img src=".docs/media/agents.gif" width="100%" alt="Agents in split panes: a prompt is sent, the pane switches to working, Ctrl+B splits the tab" />
</p>

## Quick start

Install the app with one command. It downloads the newest release, checks its SHA-256 against the release's `SHA256SUMS.txt` and installs it with no first-run warning:

```bash
curl -fsSL https://agent.skribly.pl/install.sh | bash        # macOS and Linux
brew install --cask skribly/tap/skribly-agent               # macOS with Homebrew
```

```powershell
irm https://agent.skribly.pl/install.ps1 | iex              # Windows PowerShell
scoop bucket add skribly https://github.com/skribly/scoop-bucket; scoop install skribly/skribly-agent
```

Or download an installer from [agent.skribly.pl](https://agent.skribly.pl/download/) or the [Releases](https://github.com/skribly/agent/releases/latest). Skribly is a free open-source project and its installers are not signed with paid Apple or Microsoft certificates, so a browser download meets a one-time question on the first start: on macOS **Open Anyway** in System Settings → Privacy & Security, on Windows **More info → Run anyway**, and on Linux `chmod +x` for the AppImage. [Getting started](.docs/how-to/getting-started.md#installation) lists every file, those steps and how to check a download; [Code signing](.docs/how-to/code-signing.md) explains why the commands avoid the question. `skribly mcp`, the MCP server for your own coding agent, is in [CLI and MCP](.docs/reference/cli-and-mcp.md#mcp-server); the shortcuts are in [Agents and workspaces](.docs/how-to/workspaces.md#keyboard-shortcuts).

To run it from source:

```bash
nvm use
npm ci
npm run dev
```

`npm run dev` opens the Electron window; in a plain browser the interface runs on demo data. Node 26 is needed (`.nvmrc`), plus `git` and at least one coding agent such as Claude Code.

## Features

- **Agents work side by side** in tabs and split panes and tell you themselves when they are waiting for you.
- **Agent guard (off by default).** Agents ask before deleting files, force pushing, wiping databases, removing containers, publishing and other dangerous commands, and you choose the command groups each agent may run without asking. Skribly writes into the Claude Code, Codex (experimental) and OpenCode configuration only after you confirm a preview, backs each file up, and removes exactly its own entries ([Agent guard](.docs/how-to/agent-guard.md)).
- **Answer approvals from the pane or the notification.** The question, the command and the buttons Yes / Yes, don't ask again / No appear under the pane (and on a macOS notification); the app reads the screen again before it sends the key and says "Already answered" if the question is gone; `Ctrl+B` `d` focuses the next pane that waits ([Agents and workspaces](.docs/how-to/workspaces.md)).
- **Tasks come from your tracker as files**, not through copy-paste: `TASK.md` and `STATE.md` per task, with your binding notes for the agent and the tracker's attachments (plus files you add) in the task folder, and a copy of the project's `AGENTS.md` for an agent that does not read it itself ([Tasks and trackers](.docs/how-to/tasks-and-trackers.md)).
- **Tracker changes reach you and the agent, and only the new part.** Skribly watches your assigned and started tasks lightly (not while the window is hidden), marks a task "changed in tracker", and gives an agent only the comments it has not seen ([Tasks and trackers](.docs/how-to/tasks-and-trackers.md)).
- **Agents hand work to each other** through state files and pipelines instead of through you.
- **Commits follow your repository's style** and never get AI trailers, including commits made by agents.
- **Everything runs locally.** No account, no telemetry; your agents use their own logins and API keys.
- **Privacy and network are on one page.** **Settings → Privacy and network** lists every connection the app makes and every folder it touches outside its own data, checked against the code by a test, and has a switch that turns the app's own network calls off ([Privacy sheet](.docs/reference/privacy.md)).
- **Every past session in one list.** Claude Code, Codex and Copilot CLI sessions of one project or all of them, with search, and one key to reopen a session in its folder with the agent's own resume command.
- **One honest usage board.** Tokens per day, agent and project from the files your agents already leave, with the four kinds apart, and "no data" where an agent exposes nothing.
- **What the tokens cost, next to them.** An estimate from a dated price table on the board, the chart, the dashboard, the session toolbar and the tray, with the breakdown on hover, your currency, subscriptions shown as API equivalent, quiet budgets and your own prices; every part can be switched off.
- **A useful tray menu.** The menu bar icon shows how many agents work, wait and are done, the newest inbox items, your projects, the quiet-notifications and no-network switches and today's tokens, and a choice takes you to the agent or project.
- **Review a diff, send the notes to the agent.** Note a line or a range in the diff, see all notes in one list, and send them as one message with the file, lines and quoted code; nothing goes before you press send ([Code and git](.docs/how-to/code-and-git.md)).
- **Review every changed file on one page.** One page lists the diffs of the uncommitted changes or of everything going into the merge request; tick files as reviewed (the mark is cleared when the file changes), jump to the next unreviewed one with `N`, click a line number for a note and send them all to the running agent, to a new session, or to the clipboard ([Code and git](.docs/how-to/code-and-git.md)).
- **Take your data with you, bring your setup in.** **Settings → Import and export** writes your projects, pipelines, extensions, settings and tasks into one open zip without any secret, imports such an archive with a preview and a backup, and reads Herdr and your agents' own rules, commands, skills and MCP entries as a read-only preview ([Import and export](.docs/how-to/import-export.md)).
- **Every worktree in one list.** The Worktrees view shows the git worktrees of all your projects with their branch, last commit, distance to the upstream and the main branch, changes, merge state and the pane working in each, and removes a tree only when it is clean, merged or pushed and unused, without ever deleting the branch ([Worktrees](.docs/how-to/worktrees.md)).
- **See what the agents did today.** The Agent work view lists the sessions of a day with what waits, what failed and what finished, puts the messages, changed files, approvals and commits of a session on one timeline, and sets two sessions side by side ([Agent work](.docs/how-to/agent-work.md)).
- **See which agent eats the memory.** The Resources view sums memory, processor and ports over each pane's whole process tree, beside free memory and swap, warns when memory is short and stops one process of a pane after a check; it reads only while it is open and the window is visible ([Resources](.docs/how-to/resources.md)).
- **The plan in your files, counted.** The **Plan** view reads the Markdown checkboxes of `TODO.md` and the plan folders, shows what is done and open per file and heading, and sends an open item to the Code view or to an agent ([Plan](.docs/how-to/plan.md)).
- **The project's docs, read safely.** The **Documents** view shows the README, the changelog with the unreleased part first, `.docs/` and `docs/` as a tree and the decision records as a table, renders Markdown without running any HTML in it, and searches titles and text ([Documents](.docs/how-to/documents.md)).

<table>
  <tr>
    <td width="50%" valign="top">
      <img src=".docs/screenshots/agents.jpg" alt="Agents view with workspaces, tabs and an agent pane" />
    </td>
    <td width="50%" valign="top">
      <h3>Agents like a multiplexer</h3>
      <ul>
        <li><b>15 agents</b>: Claude Code, Codex CLI, Cursor Agent, Gemini CLI, OpenCode, Copilot CLI, Aider, Amp, Factory Droid, Qwen Code, Goose, Crush, Kimi CLI, Grok Build and Antigravity CLI, detected automatically (also Claude Code installed only with the VS Code extension), plus your own commands.</li>
        <li><b>Workspaces → tabs → splits</b>, herdr/tmux style: a workspace is a repository or one of its worktrees; drag, zoom and move between panes with the <code>Ctrl+B</code> prefix.</li>
        <li><b>Live states</b>: <i>working</i>, <i>waiting for a decision</i>, <i>done</i>, <i>ready</i>, with a "Why this state?" explanation and system notifications.</li>
        <li>Worktree per agent, SSH machines, resume after restart (<code>claude --resume</code>, <code>codex resume</code>), broadcast to selected panes, hand-off through <code>STATE.md</code>, and a chat mode.</li>
        <li><b>Agent panel on the right</b>, open over any view (<code>⌘⇧A</code>): pick the agent and model, use <code>/</code> commands, plugins and Remote Control, attach files, and see session time, subagents and context. Terminal sessions get the same tools in a bar under the pane.</li>
        <li><b>Sessions that keep up</b>: pin or snooze a session, stash a half-written prompt (<code>⌘S</code>), rewind to a message, keep a goal on a session, compact a large context by hand or automatically, see when a usage limit resets, and watch a pull request until it merges.</li>
        <li><b>Chat tools</b> (new in 1.3): hide the agent's work behind counted rows and read every tool call in one tool log, start a new agent context in the same thread, get a suggested next message on request, open a side chat or a chat without a project, mention another session, a pull request or a model with <code>@</code> or <code>#</code>, attach files to an approval, settle a finished session, and open a past session from the history as a chat.</li>
        <li><b>Remote view and guest links</b> (new in 1.3): off at every start. A phone or a browser on the same local network follows the chat threads and terminal panes of this computer, and with a second switch answers an approval or sends a message; a guest link shows one chat thread and can only propose a message, which you send or dismiss (<a href=".docs/how-to/session-tools.md#remote-view-on-the-local-network">Session tools</a>).</li>
        <li><b>Window snapshot</b> (new in 1.3): attach a snapshot of another desktop window to the draft, with its on-screen text read by the system's own text recognition on your computer, nothing captured until you open the list (<a href=".docs/how-to/workspaces.md#window-snapshot">Agents and workspaces</a>).</li>
        <li><b>Agents over ACP</b> (new in 1.3): start an agent of the Agent Client Protocol registry in a pane, with its plan, transcript and approvals beside the terminal sessions.</li>
        <li><b>State from the agent itself</b> (new in 1.3, off by default): hooks for Claude Code, Codex, Gemini CLI and Cursor tell the app when an agent works or waits, written after a confirmation with a backup and removed exactly (<a href=".docs/reference/settings.md">Settings reference</a>).</li>
        <li><b>A session in its own window</b> (new in 1.3), with the files it changed and their diffs, session groups across projects, and <code>Ctrl+Tab</code> between the sessions used last.</li>
        <li><b>Pasted keys become chips</b> (new in 1.3): an API key of a known shape that you paste or quote into a chat becomes a chip and reaches the agent as a variable, the app asks before text with such a key goes to an agent from the Code view, your review notes or a plan, and one switch hides private data in the window while you share the screen.</li>
        <li><b>Subscription limits in the title bar</b> (new in 1.3): one button per agent shows the most used limit window of Claude Code and Codex with its reset time, and opens Settings → Cost (<a href=".docs/how-to/usage-cost.md#subscription-limits-in-the-title-bar">Usage and cost</a>).</li>
        <li><b>Keep sessions in order</b> (new in 1.4): one menu on the row of a session pins, labels, groups, moves and archives it, and holds a short note; an archive with a search keeps finished sessions, and <b>Undo</b> takes a step back (<a href=".docs/how-to/session-tools.md">Session tools</a>).</li>
        <li><b>Find and keep answers</b> (new in 1.4): bookmark an answer, reply to an earlier one, search the messages of past sessions, and save a conversation as a Markdown file with API keys of a known shape masked.</li>
        <li><b>More ways to start</b> (new in 1.4): send one message to several models, each in its own worktree, start sessions in the background, run a shell command from the chat with <code>!</code>, and drop files on a session.</li>
        <li><b>Limits you set</b>: named concurrency pools cap how many runs of a kind work at once, and a managed policy file caps permission modes for every project on the machine or in a team.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>A real IDE around the agents</h3>
      <ul>
        <li>Monaco editor with tabs, quick open <code>⌘P</code>, search in files <code>⌘⇧F</code> (ripgrep), side-by-side diffs and a bottom terminal.</li>
        <li>Files changed by an agent reload automatically.</li>
        <li><b>Agent actions on selected code</b> (<code>⌘⇧I</code>): Explain, Fix, Write tests, Review, sent to a running agent or a new session.</li>
        <li><b>Previews</b> (new in 1.4): images in the Code view, attachments in the chat, Mermaid diagrams in documents, and LaTeX formulas in answers and documents.</li>
        <li>Command palette <code>⌘K</code> for views, projects, actions and agents.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <img src=".docs/media/code.gif" alt="Quick open, selecting code and asking an agent about it" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src=".docs/media/tasks.gif" alt="Opening a Jira task and starting it with an agent" />
    </td>
    <td width="50%" valign="top">
      <h3>Tasks &amp; trackers</h3>
      <ul>
        <li>Skribly Tracker, Jira (Cloud and Server/DC), Redmine, GitHub Issues, GitLab and Linear in one list, plus local tasks.</li>
        <li><b>Start with an agent</b> writes the task to <code>.skribly/tasks/&lt;KEY&gt;/TASK.md</code>, creates <code>STATE.md</code>, a branch from your pattern (or a worktree) and launches the agent with a ready prompt.</li>
        <li>A notes box per task for the agent (binding, never edited by it), tracker attachments downloaded into the task folder (Word and HTML get a text copy) and an <b>Add file</b> button for your own files.</li>
        <li>Stage buttons (plan, implement per plan, review, estimate, comment and merge request drafts), each a fresh session with the model suggested for the task size; the draft stages only read.</li>
        <li>Drafts on the task (edit, copy, post to the tracker only after you confirm) and <b>Fetch and estimate</b> for several selected tasks through a background start queue.</li>
        <li>A <b>Recent work</b> card on Home for the last working day: resume each task's last session, or start fresh from the state file when it is large and old, in a terminal or a chat.</li>
        <li>Busy-folder detection (<b>Work in parallel</b>) and a pool of prepared worktrees with a setup command and local files copied in.</li>
        <li>Status changes, comments and time logging without leaving the app.</li>
        <li>Tokens are encrypted with the system keychain.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Git &amp; commits without AI trailers</h3>
      <ul>
        <li>Changes and index, branches, push and pull, history graph of all branches, pull requests through GitHub CLI.</li>
        <li><b>Commit suggestions without a model</b>: the pattern is learned from your history (<code>feat(scope): …</code>, <code>[KEY] …</code>, <code>KEY: …</code>, <code>#123 - …</code>), with language, type and scope from the files and the key from the branch.</li>
        <li><b>Pull and merge requests</b> (new in 1.3): create one as a draft and amend its title or body later, send a session for review in one step (commit, push, open the pull request), watch a pull request from a session until it merges, get an agent-written review tour, and do the same on GitLab through <code>glab</code>.</li>
        <li><b>A commit hook strips AI trailers</b> such as <code>Co-Authored-By</code> and "Generated with…", including from commits made by agents.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <img src=".docs/screenshots/code-history.jpg" alt="Branch history graph" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src=".docs/screenshots/pipelines.jpg" alt="A pipeline of agents on a graph" />
    </td>
    <td width="50%" valign="top">
      <h3>Pipelines</h3>
      <ul>
        <li>Several agents from different vendors working on one goal: stages run in order, steps within a stage run in parallel.</li>
        <li>Results are passed on through <code>handoff.md</code>.</li>
        <li>Built in: <i>Plan → execution → review</i>, <i>Three audits in parallel</i>, <i>Fix, tests, documentation</i>, or your own pipeline. Progress shows on a graph.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Skills</h3>
      <ul>
        <li>Skills from <a href="https://github.com/skribly/agent-skills">agent-skills</a> (<code>task</code>, <code>commit</code>, <code>review</code>, <code>handoff</code>, audits, <code>project-docs</code>…) installed with one click in each agent's own format.</li>
        <li>The project profile of <code>agent-skills init</code> and the workflow file go into every task's <code>TASK.md</code>, with no skill file rewritten.</li>
        <li>A <code>.docs/</code> documentation skeleton generated from the repository.</li>
        <li><b>Extensions tab</b>: add your own prompts, rules, skills, MCP servers and commands per agent or per technology found in the project. They are plain files (yours in the data folder, a team's in <code>.skribly/extensions/</code>), off until you switch them on for a project, exported and imported as one JSON bundle, and never hold a secret. See <a href=".docs/how-to/extensions.md">Extensions</a>.</li>
        <li><b>Build an extension by describing it</b> (new in 1.2): in <b>Extend the agent → Describe a new extension</b>, write what you miss. Claude Code or Codex builds the plugin inside its own folder under a guard, within your time limit, and you review the change before anything is enabled. Plugins keep working after app updates. See <a href=".docs/how-to/plugins.md">Plugins</a>.</li>
        <li><b>Extension profiles</b> (new in 1.3): save your plugins as a profile with the wish each was built from, move it to another computer as one file and build them again from it. Importing enables nothing. See <a href=".docs/how-to/plugins.md#extension-profiles">Plugins</a>.</li>
        <li><b>Deeper changes through a fork path</b> (new in 1.3): for a change a plugin cannot make, the app makes a git worktree of the Agent's own source, builds it and starts it as a separate development build with its own data folder, never in place of the installed app. A pull request draft is made only when you press the button. See <a href=".docs/how-to/plugins.md#deeper-changes-the-fork-path">Plugins</a>.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <img src=".docs/screenshots/skills.jpg" alt="Skills catalog" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src=".docs/screenshots/audits.jpg" alt="Security audit results" />
    </td>
    <td width="50%" valign="top">
      <h3>Audits</h3>
      <ul>
        <li>Secrets and risky patterns in code.</li>
        <li>Vulnerable dependencies from OSV.dev (npm, PyPI, Composer).</li>
        <li>Accessibility with axe-core (WCAG 2.2 A/AA) and technical SEO.</li>
        <li>Selected findings go to a new or running agent as a short task list.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Browser &amp; Docker</h3>
      <ul>
        <li>Preview your app at phone, tablet and laptop sizes, with DevTools and a screenshot for the agent.</li>
        <li>Claude, Codex, Cursor and Gemini tabs in separate profiles.</li>
        <li><b>Point at the page</b> (new in 1.4): pick an element or a region of a page for the chat, and find text on a page with <code>⌘F</code>.</li>
        <li>Share the browser with agents over the Chrome DevTools Protocol (<code>chrome-devtools-mcp</code>, Playwright MCP).</li>
        <li>Docker view: containers, compose, logs, and alerts when a container crashes or restarts in a loop.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <img src=".docs/screenshots/browser.jpg" alt="Preview browser" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src=".docs/screenshots/plugins.jpg" alt="Claude Code plugins and MCP servers" />
    </td>
    <td width="50%" valign="top">
      <h3>Claude &amp; Cursor integrations</h3>
      <ul>
        <li>Claude Code plugins from the Anthropic catalog, installed and toggled per scope.</li>
        <li>MCP servers of Claude, Codex, Cursor and Gemini toggled with one switch without destroying their config.</li>
        <li><b>MCP health check</b>: test one server (start it, handshake, list its tools, stop it, with a time limit and the command shown first) and copy an entry to another agent with a backup. See <a href=".docs/how-to/mcp-servers.md">MCP servers</a>.</li>
        <li><b>Claude Design → code</b> bridge and shortcuts to claude.ai.</li>
        <li><b>Cursor</b> tab: project rules (<code>.cursor/rules</code>), Cursor's MCP servers and "Open in Cursor".</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Themes, day &amp; night</h3>
      <ul>
        <li>Themes from your VS Code, Cursor, Windsurf and VSCodium extensions, or downloaded from Open VSX: UI, syntax and terminal in one.</li>
        <li>Separate day and night themes, following the system or switched from the status bar, with contrast checks.</li>
        <li>A self-driving tour where the cursor shows you the app.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <img src=".docs/media/day-night.gif" alt="Switching between day and night themes" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src=".docs/screenshots/settings.jpg" alt="Settings" />
    </td>
    <td width="50%" valign="top">
      <h3>Any language</h3>
      <ul>
        <li>Twelve languages ship with the app and work offline: Polish, English, German, Spanish, French, Italian, Brazilian Portuguese, Ukrainian, Czech, Japanese, Simplified Chinese and Arabic, or follow your system. Pick one with the globe in the title bar; it applies at once to the whole app: pages, tray, application menu, notifications and dialog titles.</li>
        <li>About fifty more are machine translated online, marked as such, and cached for offline use. Arabic and other right-to-left languages mirror the layout.</li>
        <li>Translate the Agent yourself in Settings: fix any text, start from the machine translation, import or export JSON and PO files, and send a finished language back to the project (<a href=".docs/how-to/languages.md">how</a>).</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>CLI &amp; MCP</h3>
      <p>Agents can drive other agents through a local API (<code>127.0.0.1</code> only, token in <code>~/.skribly/control.json</code>):</p>
<pre lang="bash">skribly agent start reviewer --kind claude \
  --project . --prompt "Review the changes in git diff"
skribly agent wait reviewer --until done --timeout 600
skribly agent read reviewer --lines 60

claude mcp add skribly -- skribly mcp</pre>
<p>The same operations are available as MCP tools. Seven of them only read, and only inside one project: the project profile, the task list and one task, the sessions, a summary of the staged diff, the repository's commit rules and the cost of one task. To connect a coding agent with those and nothing else, see <a href=".docs/reference/cli-and-mcp.md#mcp-server">CLI and MCP</a>.</p>
</td>
<td width="50%" valign="top">
<img src=".docs/media/tour.gif" alt="The self-driving tour" />
</td>
  </tr>
</table>

<details>
<summary><b>More screenshots</b></summary>
<br>
<table>
  <tr>
    <td width="50%"><img src=".docs/screenshots/dashboard.jpg" alt="Dashboard" /><br><sub>Dashboard: agents at work, tasks, commits and token usage</sub></td>
    <td width="50%"><img src=".docs/screenshots/dashboard-light.jpg" alt="Dashboard in the day theme" /><br><sub>The same dashboard in the day theme</sub></td>
  </tr>
  <tr>
    <td><img src=".docs/screenshots/tasks.jpg" alt="Tasks" /><br><sub>Tasks from Jira and Redmine</sub></td>
    <td><img src=".docs/screenshots/code-changes.jpg" alt="Changes" /><br><sub>Changes, index and a side-by-side diff</sub></td>
  </tr>
  <tr>
    <td><img src=".docs/screenshots/code-review.jpg" alt="Review notes under a diff" /><br><sub>Notes on a diff, sent to the agent in one message</sub></td>
    <td><img src=".docs/screenshots/code-review-send.jpg" alt="The review message before it is sent" /><br><sub>The message is shown before it goes</sub></td>
  </tr>
  <tr>
    <td><img src=".docs/screenshots/inbox.jpg" alt="Attention inbox" /><br><sub>The attention inbox: every session that waits for you</sub></td>
    <td><img src=".docs/screenshots/usage-board.jpg" alt="Usage board" /><br><sub>The usage board: tokens per day, agent and project</sub></td>
  </tr>
  <tr>
    <td><img src=".docs/screenshots/extensions.jpg" alt="Extensions tab" /><br><sub>Extensions: your own prompts, rules, skills, MCP servers and commands</sub></td>
    <td><img src=".docs/screenshots/privacy.jpg" alt="Privacy and network" /><br><sub>Privacy and network: every connection and folder the app uses</sub></td>
  </tr>
  <tr>
    <td><img src=".docs/screenshots/herdr.jpg" alt="Herdr panel" /><br><sub>Herdr workspaces and agents in the Agents view</sub></td>
    <td><img src=".docs/screenshots/pipelines.jpg" alt="Pipeline graph" /><br><sub>A pipeline whose steps can be moved and resized</sub></td>
  </tr>
  <tr>
    <td><img src=".docs/screenshots/mcp.jpg" alt="MCP servers" /><br><sub>MCP servers of every agent</sub></td>
    <td><img src=".docs/screenshots/claude-design.jpg" alt="Claude Design" /><br><sub>Claude Design → code</sub></td>
  </tr>
  <tr>
    <td><img src=".docs/screenshots/themes.jpg" alt="Themes" /><br><sub>Themes from your editors and Open VSX</sub></td>
    <td><img src=".docs/screenshots/tour.jpg" alt="Tour" /><br><sub>The built-in tour</sub></td>
  </tr>
</table>
</details>

## Part of the Skribly ecosystem

[Skribly](https://skribly.pl) is a private, non-commercial project of five co-authors: Dawid Olko, Piotr Smoła, Konrad Pluta, Michał Pilecki and Mateusz Olko. Its code is now open source, starting with Skribly Agent and agent-skills under the MIT licence.

|                                                                                                | Product                                                         | Role                                                                                     |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| <img src="assets/logo.svg" width="32" alt="">                                                  | **[Skribly Agent](https://github.com/skribly/agent)**           | Desktop IDE for AI coding agents: tasks, git, pipelines, skills and audits in one window |
| <img src="assets/skribly-tracker.png" width="32" alt="">                                       | **[Skribly Tracker](https://skribly.pl/apps/skribly-tracker/)** | Issue tracker: projects, issues, Kanban boards and time logs, with an API for agents     |
| <img src="https://github.com/skribly/agent-skills/raw/main/assets/logo.svg" width="32" alt=""> | **[agent-skills](https://github.com/skribly/agent-skills)**     | Portable skills for AI coding agents, with one installer for fifteen agents              |

Work is planned in Skribly Tracker, Skribly Agent turns a task into a branch, a task file and an agent session, and the agents work with agent-skills. agent-skills works on its own in any repository — Skribly is just one place that uses it.

The sites of the family: [skribly.pl](https://skribly.pl), [docs.skribly.pl](https://docs.skribly.pl) and [ui.skribly.pl](https://ui.skribly.pl).

## Development

| Script                                       | What it does                                                                                                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm run setup`                              | installs the git hooks (once)                                                                                    |
| `npm run dev`                                | the Electron window with hot reload                                                                              |
| `npm run build`                              | builds the app into `out/`                                                                                       |
| `npm start`                                  | previews the build                                                                                               |
| `npm run typecheck`                          | TypeScript for the main process and the renderer                                                                 |
| `npm run lint`                               | oxlint, warnings denied                                                                                          |
| `npm run format` / `npm run format:check`    | Prettier, write / check                                                                                          |
| `npm test`                                   | Vitest                                                                                                           |
| `npm run test:e2e`                           | Playwright, after a build; headless Linux: `xvfb-run -a npm run test:e2e`                                        |
| `npm run check`                              | every gate: types, lint, format, tests, build, header, comment, licence and standard checks                      |
| `npm run check:rules`                        | the agent-skills rules check, from a sibling `../agent-skills` checkout (not in `check`)                         |
| `npm run icons`                              | regenerates `build/icon*`                                                                                        |
| `npm run screenshots` / `npm run recordings` | regenerates `.docs/screenshots` and `.docs/media` from demo mode                                                 |
| `npm run measure`                            | the light-app budgets of `.docs/reference/budgets.md`                                                            |
| `npm run dist`                               | an installer for the current system (CI makes the releases); `dist:mac`, `dist:win`, `dist:linux` for one system |

`@skribly/core` and `@skribly/ui` are installed from the packed tarballs in `vendor/`, so a clean clone needs no token and no other repository; [Development](.docs/how-to/development.md#the-vendored-libraries) explains them.

Demo mode runs the renderer in a regular browser on sample data (`src/renderer/src/lib/mock.ts`), so screenshots and recordings need neither Electron nor real projects. Work happens on `develop` through short branches; `main` only receives merges of `develop`, and releases come from a tag on `main`. Commits are Conventional Commits in English. [Development](.docs/how-to/development.md) also covers adding agents, trackers and audit rules.

### Architecture

```mermaid
flowchart LR
  subgraph R["Renderer (React 19, zustand)"]
    V[Views] --> A[api: one typed contract]
  end
  A -- "IPC skribly:invoke" --> M
  M -- "events skribly:event" --> V
  subgraph M["Main process (Electron, Node)"]
    PTY[node-pty terminals]
    HL[Headless agents]
    GIT[Git and commits]
    TR[Trackers]
    AU[Audits]
    PL[Pipelines and skills]
    CT[Control API]
  end
  CLI[skribly CLI / MCP] --> CT
  PTY & HL --> AG[(claude, codex, cursor-agent, gemini…)]
  TR --> T[(Jira, Redmine, GitHub, GitLab, Linear)]
  AU --> O[(OSV.dev, axe-core)]
```

The `Api` and `Events` contract lives in `src/shared/types.ts`, handlers in `src/main/ipc.ts`, services in
`src/main/services/`. Details: [Architecture](.docs/reference/architecture.md) · [Security and privacy](.docs/reference/security.md).

## Documentation

|                                                                                                 |                                                                                      |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [Getting started](.docs/how-to/getting-started.md)                                              | installation, tour, first project, tracker, agent and commit                         |
| [The sidebar](.docs/how-to/sidebar.md)                                                          | sections, the panel that opens to the side, keyboard, the drawer below 900 px        |
| [Agents and workspaces](.docs/how-to/workspaces.md)                                             | tabs, splits, shortcuts, states, notifications, worktrees, SSH, chat                 |
| [Session tools](.docs/how-to/session-tools.md)                                                  | pin, stash, rewind, goals, compaction, usage limits, pull request watch, remote view |
| [Agent guard](.docs/how-to/agent-guard.md)                                                      | the commands agents ask about, groups each agent may run without asking              |
| [CLI and MCP](.docs/reference/cli-and-mcp.md)                                                   | `skribly`, `skribly mcp`, orchestration recipes                                      |
| [Tasks and trackers](.docs/how-to/tasks-and-trackers.md)                                        | tokens, permissions, `TASK.md`, `STATE.md`                                           |
| [Code and git](.docs/how-to/code-and-git.md)                                                    | editor, commit suggestion algorithm, hook without AI trailers                        |
| [Agent work](.docs/how-to/agent-work.md)                                                        | the work of a day, the timeline of a session, two sessions side by side              |
| [Worktrees](.docs/how-to/worktrees.md) · [Resources](.docs/how-to/resources.md)                 | every worktree of every project; memory and processor per pane                       |
| [Plan](.docs/how-to/plan.md) · [Documents](.docs/how-to/documents.md)                           | the plan's checkboxes; the README, changelog, `.docs/` and decision records          |
| [Pipelines](.docs/how-to/pipelines.md)                                                          | stages, parallel steps, `handoff.md`                                                 |
| [Usage board](.docs/how-to/usage-board.md) · [Usage sources](.docs/reference/usage-sources.md)  | tokens per day, agent and project, what each agent's files allow, CSV export         |
| [Usage cost](.docs/how-to/usage-cost.md)                                                        | estimated cost, currency, subscriptions, budgets, price table                        |
| [Prompt suggestions](.docs/how-to/prompt-suggestions.md)                                        | skills after `/`, saved prompts, starters from the task and the diff                 |
| [Session history](.docs/how-to/session-history.md)                                              | past sessions of every agent, search, resume, what is read                           |
| [Skills](.docs/how-to/skills.md)                                                                | agent-skills, agent directories, `.docs`                                             |
| [Extensions](.docs/how-to/extensions.md)                                                        | your own prompts, rules, skills, MCP servers and commands per agent or technology    |
| [Plugins](.docs/how-to/plugins.md)                                                              | plugins built from a wish, review, profiles, the fork path                           |
| [Import and export](.docs/how-to/import-export.md)                                              | the archive format, importing from Herdr and from your agents' files                 |
| [Audits](.docs/how-to/audits.md)                                                                | rules, OSV, axe-core, SEO                                                            |
| [Browser](.docs/how-to/browser.md)                                                              | profiles, devices, screenshots, CDP and MCP                                          |
| [Claude integration](.docs/how-to/claude-integration.md)                                        | plugins, MCP, Claude Design                                                          |
| [MCP servers](.docs/how-to/mcp-servers.md)                                                      | the servers of every agent, a health check, copy an entry to another agent           |
| [Themes](.docs/how-to/themes.md)                                                                | themes and contrast                                                                  |
| [Languages](.docs/how-to/languages.md)                                                          | twelve built-in languages, machine translation, translating the app yourself         |
| [Updates and releases](.docs/how-to/updates-and-releases.md)                                    | auto-update, versions, CI                                                            |
| [Release home](.docs/how-to/release-home.md) · [Code signing](.docs/how-to/code-signing.md)     | where releases come from; why the installers are unsigned and the free routes        |
| [Architecture](.docs/reference/architecture.md) · [Security](.docs/reference/security.md)       | processes, IPC, data files, network                                                  |
| [Light-app budgets](.docs/reference/budgets.md)                                                 | first paint, memory and polling while hidden, measured with dated numbers            |
| [Development](.docs/how-to/development.md) · [Troubleshooting](.docs/how-to/troubleshooting.md) | for contributors and when something goes wrong                                       |

## Changelog

Every notable change is recorded in [CHANGELOG.md](CHANGELOG.md).

## Authors

<table>
<tr>
<td align="center" width="20%"><img src="https://skribly.pl/img/authors/dawid-olko.webp" width="96" alt="Dawid Olko"><br><b>Dawid Olko</b><br>Fullstack / AI Developer<br><a href="https://github.com/dawidolko">GitHub</a> · <a href="https://www.linkedin.com/in/dawidolko/">LinkedIn</a></td>
<td align="center" width="20%"><img src="https://skribly.pl/img/authors/piotr-smola.webp" width="96" alt="Piotr Smoła"><br><b>Piotr Smoła</b><br>Frontend Developer / Fullstack<br><a href="https://github.com/PiotrSmola">GitHub</a> · <a href="https://www.linkedin.com/in/piotr-smo%C5%82a-181aab344/">LinkedIn</a></td>
<td align="center" width="20%"><img src="https://skribly.pl/img/authors/konrad-pluta.webp" width="96" alt="Konrad Pluta"><br><b>Konrad Pluta</b><br>AI Developer<br><a href="https://github.com/g00staw">GitHub</a> · <a href="https://www.linkedin.com/in/konrad-k-pluta/">LinkedIn</a></td>
<td align="center" width="20%"><img src="https://skribly.pl/img/authors/michal-pilecki.webp" width="96" alt="Michał Pilecki"><br><b>Michał Pilecki</b><br>AI Developer<br><a href="https://github.com/Prawy126">GitHub</a> · <a href="https://www.linkedin.com/in/micha%C5%82-pilecki-09b6a2337/">LinkedIn</a></td>
<td align="center" width="20%"><img src="https://skribly.pl/img/authors/mateusz-olko.webp" width="96" alt="Mateusz Olko"><br><b>Mateusz Olko</b><br>AI Developer<br><a href="https://github.com/OlkoMateusz">GitHub</a> · <a href="https://olkomateusz.github.io/portfolio/">Portfolio</a></td>
</tr>
</table>

### Support

If Skribly Agent saves you time and you want to support its development, pick whichever suits you: [GitHub Sponsors](https://github.com/sponsors/dawidolko) or [Buy Coffee](https://buycoffee.to/dawidolko).

## Licence

[MIT](LICENSE) © Dawid Olko, Piotr Smoła, Konrad Pluta, Michał Pilecki and Mateusz Olko
