# Agents and workspaces

The **Agents** view works like a terminal multiplexer built for agents: workspaces (a repository or a worktree) →
tabs → splits → panes. Each pane is a terminal or a chat with an agent, with state detection, notifications and
resume after restart.

← [Documentation index](../README.md)

## Layout model

```mermaid
flowchart LR
  P[Project] --> W1[Workspace: main copy]
  P --> W2[Workspace: worktree feature/x]
  W1 --> T1[Tab 1]
  W1 --> T2[Tab 2]
  T1 --> S{Split}
  S --> A[Pane: Claude Code]
  S --> B[Pane: Codex]
  W2 --> T3[Tab 1] --> C[Pane: Chat with Gemini]
```

| Level         | What it is                                  | Where it comes from                                                                                                                                                      |
| ------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Workspace** | a project directory or one of its worktrees | A pane is assigned to a workspace by its directory: the longest matching project or worktree path. Sessions outside any project land in the **Other directories** group. |
| **Tab**       | a set of panes in one workspace             | **+** on the tab bar, `Ctrl+B c`, `⌘T`. Default name "Tab N"; double-click to rename.                                                                                    |
| **Split**     | a tree of horizontal and vertical splits    | Drag the dividers with the mouse (minimum 8% of the width).                                                                                                              |
| **Pane**      | an agent terminal, a shell or a chat        | **New session**, split shortcuts, CLI, pipelines, tasks.                                                                                                                 |

Terminals live in the app's main process, so switching views or tabs, or reloading the window, doesn't interrupt
them. When a pane is reopened, it replays its last output (up to about 400 kB per session). The layout (tabs, splits,
sizes, active workspace) is saved continuously to `layout.json` in the data directory.

When a new session has no target location, it goes to the active tab of its workspace. Once a tab has three panes,
Skribly opens a new tab so the panes don't get too narrow. Sessions started from outside (CLI, pipelines, tasks) also
get a place in the layout, and panes of closed sessions disappear on their own.

## Workspace sidebar

On the left is the **Workspaces** sidebar (hide it with its button or `Ctrl+B b`):

- one group per project (colored dot, collapsible on click), containing a **main** row and one row per worktree
  (branch name),
- under each workspace, a list of its sessions: agent avatar, name (`@name`, if the session has one) and state;
  clicking one takes you to its pane, and dragging one [changes the order](session-tools.md#order-sessions-by-hand),
- next to a workspace, a dot with the "rolled-up" state and the number of sessions,
- in the header, a badge with the number of sessions waiting for you (_waiting for a decision_ or _done_),
- **+** next to a project (on hover) creates a worktree, and the trash icon next to a worktree removes it.

The state of a tab, workspace and project is the most important state among its panes, in this order:
_waiting for a decision_ → _done_ → _working_ → _starting_ → _ready_ → _finished_.

## Pane

The header of a terminal pane contains, from left to right:

| Element            | Action                                                                          |
| ------------------ | ------------------------------------------------------------------------------- |
| ☑                  | selects the pane for [broadcast](#broadcast)                                    |
| avatar and title   | double-click to change the title (`Enter` saves, `Esc` cancels)                 |
| `@name`            | session name for the CLI and MCP                                                |
| ⑂ branch           | the session works in a separate worktree                                        |
| machine            | the session runs on an SSH machine                                              |
| **resumed**        | pane restored after a restart                                                   |
| **folder missing** | the folder is gone; [the pane offers a repair](#when-the-folder-is-gone)        |
| project            | project name (when there's no worktree)                                         |
| state badge        | clicking it opens ["Why this state?"](#why-this-state)                          |
| ⇄                  | [hand off work to another agent](#handing-off-work)                             |
| split right / down | opens **New session** with a location next to this pane                         |
| maximize / restore | same as `Ctrl+B z`                                                              |
| ✕                  | closes the pane; for an agent that is working or waiting, asks for confirmation |

Closing a tab closes all of its sessions (after a confirmation showing how many sessions are still working).

## New session

**Agents → New session** (or `Ctrl+B a`, the split button in a pane, or the command palette "New session: …").

| Field                             | Meaning                                                                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Agent                             | an agent card or **Terminal** (plain shell). Agents that aren't installed are folded under the cards.                        |
| Project                           | the directory the session starts in                                                                                          |
| Working copy                      | **Main**, an existing worktree or **+ New worktree…** (branch field; the worktree is created from the project's base branch) |
| Machine                           | **This computer** or an SSH machine from settings                                                                            |
| Name for the CLI and other agents | `[a-z][a-z0-9_-]{0,31}`, e.g. `reviewer`, `impl-1`                                                                           |
| Mode                              | **Chat** (headless mode, the first choice) or **Terminal** (interactive agent); the last choice is kept                      |
| Permission mode                   | chat only, see [Permission modes of a chat](#permission-modes-of-a-chat)                                                     |
| Send the same task to several     | one message for several agents, see [below](#send-one-task-to-several-agents)                                                |
| First message                     | sent right away; `Enter` starts the session, `Ctrl+Enter` (`⌘↵`) starts it in the background                                 |

### Permission modes of a chat

A chat runs the agent without a window to ask in, so its mode decides beforehand what the agent may do. The menu lists
only the modes the agent has.

| Mode             | Claude Code         | Cursor Agent    | Antigravity CLI                  | Codex CLI               | Other agents      |
| ---------------- | ------------------- | --------------- | -------------------------------- | ----------------------- | ----------------- |
| **Supervised**   | `default`           | `--mode ask`    | `--mode plan`                    | read-only sandbox       | read-only         |
| **Accept edits** | `acceptEdits`       | no flag         | `--mode accept-edits`            | workspace-write sandbox | their edit switch |
| **Auto**         | `auto`              | `--auto-review` | `--mode auto`                    | no                      | no                |
| **Full access**  | `bypassPermissions` | `--force`       | `--dangerously-skip-permissions` | without a sandbox       | no                |

In **Supervised** the agent changes nothing. In **Accept edits** it edits files, and Cursor and Antigravity refuse every
command, which they say only in the answer. In **Auto** the agent checks each step itself, runs the safe ones and refuses
the risky ones. New chats with Cursor and Antigravity start in **Auto**, the others in **Accept edits**, unless the project
has a default of its own. OpenCode, Amp, Goose, Crush and Kimi have no such switch and follow their own settings.

### Copy and paste in a terminal

| System  | Copy                                                       | Paste                                    |
| ------- | ---------------------------------------------------------- | ---------------------------------------- |
| Windows | `Ctrl+C` with selected text, `Ctrl+Shift+C`, `Ctrl+Insert` | `Ctrl+V`, `Ctrl+Shift+V`, `Shift+Insert` |
| Linux   | `Ctrl+C` with selected text, `Ctrl+Shift+C`, `Ctrl+Insert` | `Ctrl+Shift+V`, `Shift+Insert`           |
| macOS   | `⌘C`                                                       | `⌘V`                                     |

Copying with `Ctrl+C` clears the selection, so the next `Ctrl+C` stops the program. A right click offers the same on every
system. When an agent uses the mouse itself, hold `Shift` (`Option` on macOS) while you select.

In terminal mode Skribly opens a login shell (`$SHELL -l`, and on Windows `pwsh` or `powershell.exe`) and types the
agent command into it with the first message as an argument (Gemini and Copilot get it via `-i`). Agents that don't
accept a message as an argument (OpenCode, Aider) get it typed in after launch. Sessions have the environment
variable `SKRIBLY_TERMINAL=<id>`.

### Start sessions in the background

`Ctrl+Enter` (`⌘↵`) in the message field, or **Run in the background**, starts the session and leaves the dialog open
with the same agent, project, mode and working copy. The message is empty and has the focus, so you can write the next
one while the first session starts. When each session gets a new worktree, the dialog proposes the next free branch:
`feature/basket`, then `feature/basket-2`.

The sessions start one after another and are listed under the message. They do not take the tab you see or its focus.
You can close the dialog; the rest still start. A session that did not start says why, and its message is kept until you
close the app: **Try again** starts it as it was, **Edit** puts it back into the form.

### Send one task to several agents

Turn on **Send the same task to several agents** in the Terminal or Chat mode and click the cards of the agents, for
example Claude Code, Cursor and Antigravity. **Run sessions** gives each of them the same message, a session and a
worktree of its own. Each agent starts with its **Default** model; open its row to choose other models or several of
them, or to type a name the list does not have.

The branch is named after the first words of the message (`agents/add-a-file`) when you type none, with the agent or the
model at the end: `agents/add-a-file-cursor`. A branch that exists already gets a number. With one agent and one model
nothing is added to a typed branch. The sessions run on this computer. Every agent uses the limits of its own account.

A chat that ends while you look at another pane is marked **done** in the sidebar and waits in the inbox under **Chats
with a new answer** until you open it. **Show the changes beside the pane** in the header of a chat lists the files that
its agent changed.

## Keyboard shortcuts

Press `Ctrl+B` first (release it), then the key, as in tmux. The prefix stays active for 2 seconds, and a **Ctrl+B…**
badge pulses on the tab bar. Shortcuts are intercepted before they reach the terminal, so they work with focus in a
pane. They don't work while a dialog or the palette is open.

| Shortcut                   | Action                                                                 |
| -------------------------- | ---------------------------------------------------------------------- |
| `Ctrl+B` `v` or `%`        | split right (new shell in the active pane's directory)                 |
| `Ctrl+B` `-` or `"`        | split down (new shell)                                                 |
| `Ctrl+B` `a`               | new agent session next to the active pane (**New session** dialog)     |
| `Ctrl+B` `c`               | new tab in the current workspace                                       |
| `Ctrl+B` `n` / `p`         | next / previous tab                                                    |
| `Ctrl+B` `1` … `9`         | tab by number                                                          |
| `Ctrl+B` `→` `↓` / `←` `↑` | focus the next / previous pane in the tab (in order, wrapping around)  |
| `Ctrl+B` `z`               | maximize / restore the active pane                                     |
| `Ctrl+B` `x`               | close the active pane                                                  |
| `Ctrl+B` `w`               | next workspace                                                         |
| `Ctrl+B` `b`               | show / hide the workspace sidebar                                      |
| `Ctrl+B` `i`               | open / close the attention inbox                                       |
| `Ctrl+B` `u`               | mark the active session as unseen, or as seen again                    |
| `Ctrl+B` `d`               | focus the next pane that waits for a decision (only when you press it) |
| `Ctrl+B` `?`               | shortcut cheat sheet                                                   |
| `Ctrl+B` `Ctrl+B`          | cancels the prefix                                                     |
| `⌘D` / `⌘⇧D` (macOS)       | split right / down                                                     |
| `⌘T` (macOS)               | new tab                                                                |

Note: `Ctrl+B` never reaches the program running in the terminal. If you use tmux in a pane or a `Ctrl+B` shortcut in
your shell, change the prefix in that program.

Global (app-wide) shortcuts:

| Shortcut               | Action                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| `⌘K`, `⌘⇧P`            | command palette: views, projects, "New session: <agent>", "New terminal", actions               |
| `⌘⇧U` (`Ctrl+Shift+U`) | attention inbox: the Agents view with the list of sessions that wait for you                    |
| `⌘1` … `⌘9`            | sidebar views: Dashboard, Agents, Tasks, Code & git, Pipelines, Skills, Audits, Browser, Docker |
| `Esc`                  | closes the palette and dialogs                                                                  |

## Answer an approval from the pane or the notification

When an agent waits for a permission, Skribly reads the question, the command or file it is about and the choices off the
screen. A bar under the pane shows the question, the command (one line, the whole text on hover) and a button for each
choice: **Yes**, **Yes, don't ask again** and **No**. Claude Code, Codex, Gemini CLI, Qwen Code and Copilot CLI (numbered
menus, answered with the digit of the choice) and Aider (yes or no) are read; for any other screen, or when Skribly is not
sure what it sees, there is no bar and you answer in the terminal as before.

A button never sends a key blindly. The app reads the screen again, and sends the keys only if the same question is still
there; otherwise it says **Already answered** and sends nothing, so a click made a moment late cannot answer the next
question. The system notification for a session that waits (when the window is in the background) shows the question and
the command, and on macOS carries the same buttons, which go through the same check; on other systems clicking it shows
the pane. Focus never moves by itself: only `Ctrl+B` `d`, a click or a notification click moves it.

## Agent states

| State      | Label                  | Meaning                                                          |
| ---------- | ---------------------- | ---------------------------------------------------------------- |
| `starting` | starting               | the session has just been created                                |
| `working`  | working                | the agent is working (there's activity in the terminal output)   |
| `blocked`  | waiting for a decision | the agent is asking for approval or a choice and waiting for you |
| `done`     | done                   | the agent finished its turn and you haven't seen the result yet  |
| `idle`     | ready                  | result seen, the agent is waiting for the next prompt            |
| `exited`   | finished               | the process has exited (exit code in the details)                |

What triggers a state change (`src/main/services/detect.ts`):

- **The agent's screen.** Each terminal has an invisible xterm twin fed the same stream, so Skribly reads the rendered
  screen (bottom lines, the cursor line, the window title) rather than raw ANSI sequences. Each agent has rules
  ("manifests") for the _waiting for a decision_ and _working_ states, e.g. for Claude Code the "Do you want to…?"
  question with a "1. Yes" list, the "Enter to confirm · Esc to cancel" menu, an MCP server's input request; for
  Codex the approval dialog and the directory trust question; and similarly for Cursor, Gemini, Qwen, OpenCode,
  Copilot, Aider, Amp, Droid, Goose, Crush and Kimi. Grok Build and Antigravity CLI have no rules of their own yet. Generic rules catch `(y/n)`, "Press Enter to continue" and a
  password prompt at the cursor. The rules are conservative: a false _waiting for a decision_ is worse than a late one.
- **Output activity.** When no pattern matches, output within the last 1.5 s means _working_ (minor screen refreshes
  are ignored). After 2.5 s of silence the session ends its turn: _done_ if there was real work and the result hasn't
  been seen, otherwise _ready_. Shorter pauses don't change the state, so it doesn't flicker.
- **Agent recognition.** Skribly checks the foreground process (including an agent started manually in a shell or via
  an interpreter, e.g. `node …/claude`) and the screen, so a **Terminal** pane with a manually started `codex` gets
  Codex's avatar and rules.
- **Viewing.** When a pane in the _done_ state is visible and the Skribly window has focus, the session moves to
  _ready_.
- **Process exit.** The session moves to _finished_.

No plugins or hooks in the agent are needed for this. For Claude Code, Codex, Gemini CLI and Cursor, **Settings →
Sessions & control → Agent state from hooks** can add hooks, so the state comes from the agent itself
([Settings reference](../reference/settings.md)).

### Why this state?

Click the state badge in the pane header. The dialog shows the state, the recognized agent, the state source
(**agent screen pattern**, **output activity**, **process exited** or **none**), the foreground process, the rule that
matched, and the last 24 lines of the screen without control codes. It's the first place to look when the state
seems wrong.

## Notifications

| Where                             | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Badge on the **Agents** icon      | the number of sessions that wait for you, as in the attention inbox (or, when nothing is waiting, the number working)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Dock icon (macOS, Linux) and tray | the same number; on macOS it is also shown next to the tray icon, and the tray tooltip says it in words                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Screen reader                     | a polite announcement ("Waiting for you: 2") whenever that number changes; no sound is played                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Status bar                        | "N working · M waiting", today's cost once it is known, and a note when the daily budget is near or passed; press it for [the work of the day](#the-work-of-the-day)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| In-app message                    | an agent in a pane you can't see (another view, workspace, tab, or another pane maximized) asks for a decision ("… is waiting for your decision.") or has finished its turn ("… finished its turn.")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| System notification               | an agent asks for a decision ("<session> is waiting for a decision") or finished a turn after at least 15 s of work ("<session> is done"), and you can't see it: the window is in the background, or the session's pane is not on screen. Silent unless you switch the sound on; none for a muted agent or project; several within four seconds fold into one ("N sessions are waiting for you") that opens the inbox. Clicking one session's notification shows the window and the pane. When Skribly could read the question, the notification also carries it and the command, and on macOS it has buttons that answer it (see [Answer an approval](#answer-an-approval-from-the-pane-or-the-notification)). On macOS the Dock icon also bounces. Plain shells don't notify. |
| `skribly notify`                  | an agent or script can send a notification itself ([CLI and MCP](../reference/cli-and-mcp.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

### The work of the day

The counts in the status bar are a button. It opens **Agents' work today**: how many agents work now and how many wait
for you, the sessions, finished turns and turns that ended with an error since midnight, the pipeline steps that ask a
question (press one to open Pipelines), the tokens and the [estimated cost](usage-cost.md) of the day, and the daily
budget. It counts panes, chats and pipelines; a plain shell is left out. A turn shorter than six seconds is
counted only when the agent itself says it is done, because a redrawn screen looks the same.

While an agent works, the panel has **Stop every agent**; the command palette has it too. The app first asks and lists
the agents that work now, panes and chats together. Each one then gets the key its program stops on (Esc or Ctrl+C), a
session over ACP gets a cancelled turn, and a chat the same as its Stop button. The sessions stay open and the files stay
as they are at that moment. Messages that waited in the queue of a chat or of an ACP session are not sent. An agent that
waits for your decision is left alone, because it does nothing until you answer, and so are pipelines: the question says
when one still runs and leads to it.

The counts survive a restart (`harness-day.json` in the app's data folder keeps session ids and numbers, no text) and
start again at midnight. Tokens and cost need the consent to read the session files (Settings → Privacy and network);
until then the panel says so and shows no amount. Nothing is read while the window is hidden.

### Agents that keep running through a restart

**Settings → Agents → Agents keep running through a restart** (off by default; macOS and Linux, needs `tmux`) runs each
local pane inside a tmux session on a tmux server of its own (`tmux -L skribly`, with no configuration file, so your own
tmux is untouched). Quitting or updating Skribly only detaches the panes; the next start, with **Restore sessions** on,
attaches the panes to the processes that are still running instead of resuming or starting anything. Closing a pane ends
its session. Remote (SSH) panes and systems without `tmux` work as before, and if the tmux server cannot be prepared a
pane starts as a normal one. Environment values reach a session through tmux's `update-environment` (names only on the
command line; nothing is written to disk). You can list or end sessions yourself with `tmux -L skribly ls` and
`tmux -L skribly kill-server`.

### Changes beside a pane

The **Show the changes beside the pane** button in a pane's header (the file-diff icon) opens a narrow list to the right
of the terminal: the files that the pane's own working folder changed (its worktree when it has one), with added and
removed lines, the largest change first, and the branch. It reads git when you open it and again when the pane's agent
changes state, never on a timer. `Ctrl+B d` jumps to the next pane that waits for a decision, only when you press it.

### Attention inbox

The **Inbox** button on the tab bar of the Agents view (`Ctrl+B i`, or `⌘⇧U` from any view, or the command palette) lists
every agent session that needs you, newest first:

- **waiting for an answer** (the agent asks for a permission or a choice),
- **ended with an error** (the process exited with a non-zero code),
- **done**, a result you have not looked at yet.

![The attention inbox with a question, a result and an error](../screenshots/inbox.jpg)

Below the sessions the inbox also lists the **tasks that wait for you**, one row per task, with the reason: **changed in
the tracker** (a change you have not opened yet), **waiting for review** (stage "weryfikacja") or **done, ready to
archive** (stage "gotowe", not archived). A row clears itself when its reason is gone: you open the change, the stage
moves on or you archive the task. Clicking a row opens the Tasks view for its project.

Each row shows the agent, the session name, the project, the task key if the session has one, the last line of meaning
from the screen (for a question, the question) and how long it has waited. Click a row, press `Enter` or its digit
(`1` … `9`) to jump to the pane with the cursor in it. `↑` `↓` `Home` `End` move between rows, `S` (or the **Seen**
button) marks a result or an error as seen, and `Esc` goes back to the panes.

A result or an error leaves the list once you have seen it: opening the pane counts, and so does marking it. A question
stays listed until the agent works again, because it still waits for you, but once you have seen it (its pane is on
screen in the focused window) it is no longer counted in the badges, the dock and the announcement, and its row moves
below the unseen ones, marked "seen, still waiting". The seen state is kept per session in
`attention.json` in the data folder, so a result you never looked at is still listed after a restart. The list uses the
same state detection as the pane headers and updates from its events; it does not poll. Sessions in Herdr are not in it:
their states are read only while the Herdr panel is open.

To come back to a session later, mark it as unseen again: **Mark the session as unseen** in the clock menu
beside the session, or `Ctrl+B u` for the active pane. It returns to the inbox and to the counts with its earlier line, or with the
last line on its screen when it had none, and it raises no notification. A pane on screen stays unseen until you leave it
and open it again, or click in it. The same item and keys mark it as seen. A session whose agent is working has nothing
to come back to, so it cannot be marked, and the mark clears when the agent works again.

#### Pin, snooze and settle

The buttons beside a session in the Agents view and its overview offer three ways to park it:

- **Pin** keeps the session at the top of its list.
- **Odłóż sesję** (snooze: for an hour, until tomorrow morning or for good) hides it from the inbox and from "waiting for you" until
  that time, then it comes back by itself.
- **Oznacz sesję jako załatwioną** (settle) marks finished work. The session leaves the same lists for good and shows a
  **Załatwiona** badge until you press **Otwórz sesję ponownie**. Settling does not stop the agent or close the pane.
  When the session works in a linked worktree and the project trusts a `settle` command from `.skribly/actions.json`,
  settling runs it there (see [checked-in setup and settle](tasks-and-trackers.md#checked-in-setup-and-settle)).

A session in which nothing happened for a few days and that was not snoozed stands in a list of its own at the bottom of
the inbox: see [a session you left](session-tools.md#be-reminded-about-a-session-you-left).

Unpinning, settling and snoozing can be taken back with **Undo** for a few seconds, and a session you are done with can
move to the [archive](session-tools.md#archive-a-session), out of the sidebar and the search, until you restore it.

In **Settings → Editor & notifications → Notifications** you can turn system notifications off, switch the sound on
(it is off by default), and mute single agents or projects. A muted agent or project raises no system notification, but
its sessions still appear in the inbox and in the counts. A session you are looking at, with its pane on screen in the
focused window, never notifies. The in-app message is separate and follows the rule in the table above.

## Tray menu

The icon in the macOS menu bar (the tray on Windows and Linux) opens a menu that is rebuilt whenever a session changes
status, the inbox, the settings, the projects or the display language change (and not otherwise: nothing polls).
From the top:

- **Working: N · Waiting: M · Done: K**: the agents that work; the sessions that wait for a decision or ended with an
  error; the finished ones you have not looked at.
- **Attention inbox**: the five newest items of the inbox, each with its reason (Waiting, Failed, Done). Choosing one
  shows the window on that agent.
- **Open projects** (projects with a session in the Agents view) and **Recent projects** (the others, pinned first, then
  the newest added), at most five each. Choosing one shows it in the Agents view.
- **Quiet notifications (no sound)** and **No network calls by the app**: the same two settings as Settings → Editor &
  notifications → Sound of notifications (off = quiet) and the privacy sheet. Change one here or there and the other
  follows at once.
- **Tokens used today**: shown only when the usage board has a number for today; read at most once a minute, and only
  after something else changed.
- **Show Skribly**, **Settings**, **Check for updates** (the same action as in Settings; with the network switch on it
  says the network is off) and **Quit**.

Names longer than 36 characters are cut with an ellipsis. On macOS the number of sessions waiting for you is also shown
next to the icon. On Windows and Linux there is no text next to the icon, the number is in the tooltip, and a click on
the icon shows the window (right click opens the menu); on Linux the menu needs a desktop with tray support
(AppIndicator or the StatusNotifier protocol). If the window was closed on macOS, choosing an agent or a project opens
the window but may not move to that item.

## Resuming after restart

**Settings → Sessions & control → Restore sessions after restart** (on by default).

- Tabs, splits and panes return to their places (the layout is in `layout.json`, the list of panes in
  `sessions.json`), with the same IDs, names, worktrees and tasks.
- Agents for which Skribly found a native session ID resume the conversation and get a **resumed** badge:

  | Agent                                                   | Resume                                        |
  | ------------------------------------------------------- | --------------------------------------------- |
  | Claude Code, Cursor Agent, Droid, Qwen Code, Grok Build | `--resume <id>`                               |
  | Codex                                                   | `codex resume <id>`                           |
  | Copilot CLI                                             | `--resume=<id>`                               |
  | OpenCode, Crush, Kimi CLI                               | `--session <id>`                              |
  | Antigravity CLI                                         | `--conversation <id>`                         |
  | Goose                                                   | `goose session --resume --session-id <id>`    |
  | custom agent                                            | resume arguments from its definition (`{id}`) |

  A new Claude Code session is started with the ID of its conversation (`--session-id`), so two sessions in one folder
  never resume each other's. The ID counts once something was said: an empty conversation cannot be resumed, and its pane
  comes back as a shell. After `/clear`, and for Codex, which has no such option, the app finds the new conversation by
  its file when a turn ends.

- Other panes (shells, agents without a session, Amp, SSH sessions) start as a fresh shell in the same directory with
  a hint showing which command will start the agent again.

The panes of earlier sessions, not only the ones open at the last quit, are in the [session history](session-history.md).

### When the folder is gone

A worktree can be removed, a disk unplugged or a project renamed while its sessions are still in the app. A terminal pane
whose folder is gone starts in your home folder, and a chat cannot get an answer. Both show the missing folder and offer
three ways on:

| Button                           | Terminal pane                                                       | Chat                                                        |
| -------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| **Choose another folder…**       | starts again in that folder                                         | goes on in that folder                                      |
| **Continue without the project** | starts again in an empty folder under the app data folder           | becomes a [chat without a project](#chat-without-a-project) |
| **Check again**                  | starts again in the restored folder and resumes the agent's session | the offer goes away once the folder is back                 |

- A pane keeps its name, title, pin and label. When its agent is working, the app asks before it starts the pane again.
- Most agents keep a session with the folder it ran in. In another folder only Codex and Copilot CLI resume it; any other
  agent starts a new session, and the first line of the pane says so. The old conversation stays in the agent's own
  history.
- A chat keeps its messages. In another folder its agent starts a new session and gets the earlier turns with the next
  message.
- A folder inside another project of the app moves the session to that project.
- A chat checks its folder when you open it, when an answer ends and when you come back to the window.

Quitting the app ends all terminal processes. Skribly doesn't keep a background server like tmux does. Continuity
comes from the agents' native resume and state files (`STATE.md`, `handoff.md`).

Chats work differently: they are kept in the UI's memory and don't come back after a restart (you can resume the
conversation in a terminal, e.g. `claude --resume`).

## Worktrees for agents

A worktree is a separate directory with the same git history. Two agents in two worktrees don't overwrite each
other's files.

**How to:**

1. In the workspace sidebar, hover over a project and click **+** (or choose **+ New worktree…** in **New session**).
2. Enter the branch and base. An existing branch is checked out into the worktree; a new one is created from the base
   (by default the project's base branch, otherwise `HEAD`).
3. **Create**. The worktree appears as a separate workspace.

| Detail      | Value                                                                                                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Directory   | `~/.skribly/worktrees/<repo>/<branch>` or the directory from **Settings → Sessions & control → Worktree directory**                                                                                       |
| `.skribly/` | added to `.git/info/exclude`, so it never ends up in commits                                                                                                                                              |
| Removal     | trash icon next to the worktree → `git worktree remove` and `git worktree prune`. **The branch is kept.** With uncommitted changes git refuses, and Skribly asks whether to remove it anyway (`--force`). |
| Refresh     | the worktree list refreshes every 30 s, so worktrees created in a terminal show up too                                                                                                                    |

## SSH machines

An agent can work on a server while its pane stays in Skribly.

**How to:**

1. **Settings → Sessions & control → SSH machines**: enter a name (e.g. `ci-server`) and an `ssh` target: `user@host`
   or an alias from `~/.ssh/config`. **Add**.
2. In **New session**, choose the machine in the **Machine** field.

Skribly opens `ssh -t <host>`, changes to the session directory (or, if it doesn't exist on the server, to the home
directory), starts a login shell and runs the agent in it. The agent must be installed on the server. After a
restart, an SSH session comes back as a new connection with a shell, without resuming the agent.
Authentication is handled by OpenSSH (keys in `ssh-agent` or `~/.ssh/config`). Skribly doesn't store passwords.

## Broadcast

One prompt to several agents at once, e.g. "run the tests and describe the failures".

**How to:**

1. Tick ☑ in the pane headers.
2. Type the text in the field on the tab bar ("To N selected…").
3. Press `Enter` or the send button.

The text is delivered to every running pane as if you had pasted it (_bracketed paste_ mode) and confirmed with
Enter. Exited panes are skipped.

## Handing off work

The ⇄ button in an agent pane's header hands the work over to another agent without replaying the conversation.

1. **Send request**: the current agent saves its state (what's done, the next step, decisions, open questions) to a
   file: `.skribly/tasks/<KEY>/STATE.md` when the session is about a task, otherwise `.skribly/handoff.md`.
2. **Run <agent>**: the new agent starts in the same directory (and the same worktree) next to the previous one, with
   the prompt: read the state file (and `TASK.md`), `git status`, `git diff`, summarize in 3 points and continue.

It's best to do step 2 after step 1. The new agent starts from a few dozen lines of state instead of the whole
transcript.

## Chat mode

Chat is an agent run headless: each message is a separate invocation with the session ID from the previous reply, so
the agent remembers the conversation, and no process runs between messages. The pane shows text, tool calls (▸) and
errors.

| Key                         | Action                                                   |
| --------------------------- | -------------------------------------------------------- |
| `Enter`                     | send                                                     |
| `Shift+Enter`               | new line                                                 |
| `Alt+PageUp` `Alt+PageDown` | scroll to your previous or next message, then to the end |
| **Stop**                    | interrupt the reply                                      |

The thread follows a running answer while you are at its end. Scroll up, or jump to an earlier message, and it stays where
you read until you come back to the end or send a message.

| Agent           | Invocation                                          | "can modify files"              | read-only                |
| --------------- | --------------------------------------------------- | ------------------------------- | ------------------------ |
| Claude Code     | `claude -p … --output-format stream-json --verbose` | `--permission-mode acceptEdits` | `--permission-mode plan` |
| Codex           | `codex exec --json …`                               | `--full-auto`                   | `--sandbox read-only`    |
| Cursor Agent    | `cursor-agent -p … --trust` and JSON output         | `--force`                       | (no flag)                |
| Gemini CLI      | `gemini -p …`                                       | `--approval-mode auto_edit`     | (no flag)                |
| Copilot CLI     | `copilot -p …`                                      | `--allow-all-tools`             | (no flag)                |
| Aider           | `aider --message … --yes-always`                    | (no flag)                       | `--dry-run`              |
| Grok Build      | `grok -p …`                                         | `--permission-mode acceptEdits` | (no flag)                |
| Antigravity CLI | `agy -p … --output-format stream-json`              | `--mode accept-edits`           | (no flag)                |
| OpenCode        | `opencode run …`                                    | (no toggle)                     | (no toggle)              |

Amp, Droid, Qwen Code, Goose and Crush also have a headless mode (the flags are in `src/main/services/agents.ts`).
Kimi CLI works in the terminal only.

`--trust` answers Cursor's question whether you trust the folder, which a chat cannot show; without it the first message in
a new folder would wait for ever. Start a chat with Cursor only in a folder you trust. When an agent with JSON output writes
nothing for a minute, the chat says so, because it may wait for a sign-in that only a terminal shows.

**Find in a chat.** `Ctrl+F` (`⌘F`) with the focus in a chat pane or in the agent panel opens a find bar over the thread.
It marks every match and counts them; `Enter` and `Shift+Enter` or the arrows go to the next and the previous one, and
`Esc` closes it. It searches what the thread shows, so tool steps folded by **Hide the agent's work** are not included.
The search covers the open chat only; the [session history](session-history.md) searches older sessions.

The thread follows a running answer while you are at its end. Once you scroll up or step to an earlier match, it stays
there until you come back to the end or send a message.

Claude, Codex, Cursor and Antigravity report a session ID, so subsequent messages continue it (`--resume`,
`exec resume`, `--conversation`).

Antigravity cannot ask for a consent in a chat, so it skips a step that needs one, and the chat says so. The **Auto**
permission mode (`--mode auto`) lets it run commands that it finds safe; for the rest use the Terminal mode or its own
rules in `~/.gemini/antigravity-cli/settings.json`.

The same headless mode powers [pipelines](pipelines.md) and the **Agent** button for commits.

### Open a chat at your last message

A chat opens at its end. To read a long answer from its start instead, set **Settings → Layout and shortcuts → A chat
opens** to **At the last message**: opening a chat then puts your last message at the top of the thread. When that message
and its answer fit the view, the thread is at its end as before. A running answer is followed only while you are at the
end of the thread, so it does not pull you away from the place where you read.

### Formulas in answers

LaTeX in an answer is drawn as a formula: `$$…$$`, `\[…\]` or a code block marked `math` on lines of its own, and
`$…$` or `\(…\)` inside a sentence. A price (`$5`), a shell variable (`$HOME`) and everything in code stay text, and so
does LaTeX with an error in it. The formula is drawn when its closing sign has arrived. A formula wider than the message
scrolls sideways, also with the arrow keys after `Tab`. Selecting and quoting an answer gives the LaTeX source. The same
formulas are drawn in Markdown previews and in the [Documents](documents.md) view. Nothing is fetched from the network,
and a formula cannot hold a link, an image or a style of its own. Your own messages are shown as you typed them.

### Side chat

**Czat poboczny** in **…** under the message field opens a short chat in the agent panel next to the session, for a question
that should not mix into the main history. It starts in the supervised permission mode, keeps the last six user and
agent turns of the main thread (each cut to 1200 characters) as read-only context, and sends that context with its
first message (with every message for an agent that cannot resume a session). Nothing from the side chat goes into the
main thread by itself.

To bring a result back, press **Dodaj do głównej rozmowy** under an answer of the side chat. The app shows the main
thread, in the agent panel or in its pane, and puts the answer as a quote into its message field, after the text that is
already there. Nothing is sent until you send it, so you can shorten the quote or add a comment. The button is there while
the main thread is open. Typing `@` in the main thread and picking the side chat adds the end of the side chat to the
next message instead ([mentions](#mention-a-session-or-a-pull-request)).

### Mention a session or a pull request

In the chat composer, type `@` after a space (or at the start) to list the other chat sessions, or `#` to list the open
pull requests of the project (read through `gh` when the list first opens). A pick becomes a chip on the draft and
removes the `@` or `#`; typing on simply hides the list, so `@file` mentions for the agent still work. From the
keyboard, the up and down arrows move through the list, Enter or Tab picks, and Escape closes it. On send, the
chips add a short block to the prompt: the last four user and agent turns of a mentioned session (each cut to 800
characters) and the number, title and link of a pull request. The thread shows your text with the chip names.
After the sessions, `@` also lists the agent's models (when the agent lets you pick one); a model chip sends that one
message with the chosen model and leaves the chat's own model as it was. Only one model chip is kept.

### Chat titles from a small model

In **Settings → Agenci**, **Model do krótkich tekstów** takes the address of an OpenAI-compatible endpoint (for example a
local Ollama at `http://localhost:11434/v1` or LM Studio) and a model name. When both are set, a chat gets a title once,
after its first answer: the first question and the first answer, each cut to 600 characters, go to
`<address>/chat/completions` and the reply is trimmed to one line of at most 60 characters. The address must be on this
machine (`localhost`, a `*.localhost` name, `127.x.x.x` or `[::1]`); any other address, or one with a user name or
password, is refused (see the [privacy sheet](../reference/privacy.md)). Empty fields turn it off.

There is no API key field on purpose: the app has no safe store for such a key yet, and a hosted endpoint would send
chat text off this machine. A key-protected or remote model may come later together with a key store.

## Agent panel

The panel on the right opens over any view, with the button next to the search box or `⌘⇧A` (`Ctrl+Shift+A`). Each
project keeps its own conversations, and they return after a restart. Drag the left edge to change the width.

| Tool          | What it does                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------------- |
| Agent menu    | Chooses the agent, or installs one that is missing. Changing agents starts a new conversation.  |
| Model         | Default model, the agent's list, or any name you type. The refresh button asks the agent again. |
| Effort        | Claude Code only: `--effort` from low to max.                                                   |
| `/`           | Commands from the agent, the project, your home folder and plugins. `/clear` starts over.       |
| Plugins       | Turns Claude Code plugins on and off; the next message uses the change.                         |
| Paperclip     | Attaches files, a folder or a window snapshot. You can also drop or paste files.                |
| Edit / Plan   | Whether the agent may change files.                                                             |
| Remote        | Starts a Claude Code session with Remote Control, in the Agents view.                           |
| Terminal icon | Continues the same conversation in a terminal.                                                  |

A file over 25 MB is not attached: its path goes into the draft instead, whether you picked, dropped or pasted it, and
the agent can read it from there. Only something without a path on this computer, such as a large screenshot on the
clipboard, is refused.

The name on a file chip, in the message box or under a sent message, opens a preview of the file as it is now: an image,
highlighted code, rendered Markdown, a CSV or TSV table, a sound, or the list of files in a ZIP archive. A PDF opens in
the system's PDF reader. The preview shows the first megabyte of a long text and never changes or unpacks a file.

Under the message box you see the session time, subagents, context and cost, as far as the agent reports them.

Agent terminals have the same tools in a bar under the pane. They type into the session, so `/model`, `/effort`,
`/reload-plugins` and `/remote-control` behave as if typed by hand. The bar holds back while the agent is asking
a question, because text sent then would answer it. Subagents and context in terminals come from the Claude Code
transcript, so other agents show only the time.

A message you send in the panel while the agent answers waits in a queue under the conversation. Its buttons move it up
or down, open it in the message field to be edited, send it now or remove it. A message being edited is not sent, and
sending it puts it back in its place in the queue.

### Window snapshot

**Okno…** under the paperclip lists the windows open on the desktop with a small preview. Nothing is captured until you
open that list; on macOS the system asks for the Screen Recording permission the first time, and a refused permission
is said in the dialog. Picking a window saves a snapshot of it into the attachments folder of the app's data folder and
attaches it to the draft, like a pasted image (ADR 0006).

The app then reads the text on the snapshot with the system's own text recognition: Vision on macOS (through the
`swift` interpreter, only when the Xcode Command Line Tools are installed, so no install dialog opens),
`Windows.Media.Ocr` on Windows (with an installed OCR language), and `tesseract` on Linux when it is on the PATH. The
text is saved next to the snapshot as a `.txt` file and attached too; a line that looks like a key, a token or a
password is replaced with `••••••` in that file, but the image is not changed, so check the preview before you pick a
window. With no engine or no text, only the snapshot is attached and the dialog says why. Both files stay on this
computer until you send the draft.

### Chat without a project

With no project open, the agent panel offers **Czat bez projektu**: a scratch chat that runs in an empty folder under
the app data folder (`scratch/<date-time-id>`). Its composer shows **Przypnij do projektu**; picking a project moves
the chat to that project's folder and opens the project. The agent's own session belonged to the scratch folder, so
the next message starts a new session in the project and carries the earlier turns, like a rewound chat. Scratch
chats stay in the panel's conversation menu, marked _bez projektu_, also while a project is open, so one started
before you added a project can still be attached. Scratch folders are not removed automatically; **Usuń nieużywane
foldery szkiców** in the same empty panel removes, after a confirmation, the ones no chat, no terminal pane and no
session in the archive uses any more.

### Move a chat to another project

The button with a folder and an arrow in the header of the agent panel, and in the header of a chat pane, lists the other
projects. Picking one moves the chat to that project's folder with all its messages. The agent's own session belonged to
the old folder, so the next message starts a new session there and carries the earlier turns. A chat of the panel stays
open and the app switches to its new project; a chat pane moves to the workspace of that project.

- A chat does not move while its agent answers.
- Files are not moved, and the git checkpoints of the old repository are dropped, so **Rewind and restore files** is
  offered again only for messages sent after the move.
- A terminal session stays in its folder, because the conversation belongs to the running program. To go on elsewhere,
  [hand its work over](#handing-off-work) or open it as a chat from the [session history](session-history.md).

## Herdr panel

If you also use [Herdr](https://herdr.dev), the **Herdr** button in the tab bar of the Agents view shows its
workspaces and the agents in them, each with its state: working, waiting for a person or done. A button on a
workspace or an agent shows it in Herdr (`herdr workspace focus`, `herdr agent focus`), and the field under an agent
sends it a prompt (`herdr agent prompt`). The panel reads Herdr through its command line (`status server`,
`workspace list`, `agent list`, `pane list`), every few seconds and only while the panel is open and the window is
visible. It never starts, stops or attaches a Herdr server: when the `herdr` command is missing or the server is not
running, the panel says so with a short empty state, as it does when Herdr has no workspaces yet. Herdr refuses a
prompt for an agent that is waiting for a decision; the message is shown as it comes.

![The Herdr panel with two workspaces and their agents](../screenshots/herdr.jpg)

## Inspirations: herdr and tmux, and what Skribly does differently

The layout of workspaces, tabs and panes, the `Ctrl+B` prefix and agent states detected from the screen come from
terminal multiplexers (tmux) and agent multiplexers such as herdr. The differences:

| Topic                   | tmux / terminal multiplexers                                           | Skribly                                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Interface               | TUI in a terminal                                                      | desktop app: mouse, draggable dividers, dialogs, command palette                                                                                 |
| Processes after closing | a server keeps running in the background; you can detach and come back | quitting the app ends the processes; the layout and native agent sessions come back                                                              |
| Workspaces              | you name sessions and windows yourself                                 | a workspace is a repository or one of its worktrees, detected from the session directory                                                         |
| Beyond the terminal     | none                                                                   | headless chat, tracker tasks, git and commits, pipelines, skills, audits, browser                                                                |
| Scripting               | `tmux send-keys`, `capture-pane`                                       | the `skribly` command and an MCP server with commands for agents: start, send, wait for state, read ([CLI and MCP](../reference/cli-and-mcp.md)) |
| Prefix                  | configurable                                                           | fixed `Ctrl+B` (plus `⌘D`, `⌘⇧D`, `⌘T` on macOS)                                                                                                 |
