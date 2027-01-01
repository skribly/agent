# Session history

The session history is one list of the past sessions of the agents whose own session files Skribly can read: Claude
Code, Codex and Copilot CLI. It shows, for the open project or for all projects, the agent, the folder, the branch, when
the session started and ended, the first line of what it was about and the tokens it used. Choosing a session reopens it
in the right folder with that agent's own resume command.

← [Documentation index](../README.md)

![The session history for the open project](../screenshots/session-history.jpg)

## How to open it

- Press **History** in the toolbar of the Agents view, or
- press `Ctrl+B`, then `h` (`⌃B h` on macOS), or
- open the command palette and choose **Agent session history and resume**.

The list is read when the window opens and when you press **Refresh**. There is no timer, so a closed window or a hidden
app never reads a file.

## Using the list

- **Search** looks in the first line, the folder, the branch, the project name, the agent name and the session id. Every
  word has to match. Text in double quotes is an exact phrase: the words have to appear together and in
  order, with any run of spaces between them.
- **Search in messages**, next to the search box, also looks for the words in what you and the agent wrote. It is off by
  default and the choice is remembered on this computer. The sessions found that way come after the others and show the
  part of the message with the hit; see [Searching in messages](#searching-in-messages).
- **Agent** filters the list to one agent. It offers the agents that have sessions.
- **This project / All projects** limits the list to the project that is open, or shows everything.
- **Keyboard:** the search box has the focus when the window opens. `↑` and `↓` move through the list, `Ctrl+Home` and
  `Ctrl+End` jump to the ends, `Enter` resumes the marked session, `Esc` closes the window. The filters are ordinary
  controls in the tab order.
- Newest first. The list holds the sessions of the last 90 days, at most 500, and says when it was cut.
- Sessions in the [session archive](session-tools.md#archive-a-session) are left out until they are restored or deleted
  from it.

## In the agent panel

The folder button in the header of the agent panel (**Chats of Claude Code and other agents**, also the last row of the
panel's list of conversations) shows the same sessions in place of the conversation, grouped by project.

- The open project comes first and is unfolded; a click unfolds another one, and a search unfolds every project with a
  hit. A session in a worktree that Claude Code made counts to its repository.
- A Claude Code session shows its name, the one you gave or the one Claude Code generated. Without a name it shows its
  first line.
- **Open in Claude Code** marks a session that runs in Claude Code at this moment (`claude agents --json`). Close it there
  before you write to it here: Claude Code's documentation says that two programs in one session can lose messages.
- Choosing a session opens it as a chat and switches to its project. The next message goes on in the same session; nothing
  is copied. A session that has a chat here already opens that chat, with the messages that were added elsewhere.
- A session in a folder that is not a project of the app opens as a chat without a project.
- An agent without your consent is named with a button that gives it, and so is the setting for earlier messages.

Cursor offers no list of its chats to other programs, so **Cursor chat list** opens its own list (`cursor-agent ls`) in a
terminal. The chats of Antigravity CLI are not listed yet.

## Remote chats of Claude Code

Claude Code has no supported way for another program to list the chats of Claude Code on the web or to read them. The
**Remote** part of the list offers what its documentation describes:

| Action                      | What runs                                         |
| --------------------------- | ------------------------------------------------- |
| Add a chat                  | nothing; the link and your name for it stay here  |
| Open on claude.ai           | the system browser                                |
| Send a message              | `claude -p --cloud <id>`, with the text as input  |
| Get a copy on this computer | `claude --teleport <id>` in a terminal            |
| List in a terminal          | `claude --teleport` in a terminal, its own picker |

- A message is queued in the remote chat. Its answer does not come back here; read it on claude.ai.
- A copy needs the project to be a clone of the chat's repository. Work in the copy does not reach the remote chat.
- A chat under Remote Control runs on a computer. One started on this computer is in the local list.
- The `claude` command signs in by itself. The app never reads its token, and the switch that turns off the app's network
  calls stops the message as well.

## Searching in messages

With **Search in messages** on, a session is also listed when a word is missing from its row but stands in one of its
messages. Every word still has to match, each of them in the row or in any message of the session. When nothing matches
and the switch is off, the empty list offers to turn it on.

- The search starts when you stop typing for a moment and needs a word of at least two characters. Changing the text or
  a filter, or closing the window, stops the search before it.
- Only the messages of you and the agent count. Commands, their output and other tool calls do not.
- The app goes through the files of the listed sessions, newest first, each time you search. It keeps no index and no
  copy. One search reads at most the last 64 MB of a file and 1 GB in all, and takes at most 20 seconds; when it stops
  earlier, the window says how many sessions it got through. Narrow the list by agent or project to reach the older
  ones.
- A part of a message is shown only in this window, with keys and tokens masked. It is not logged and not sent anywhere.

## Resuming

Choosing a session opens a new pane in the session's own folder and runs the agent's resume command there:

| Agent       | Command run in the session's folder |
| ----------- | ----------------------------------- |
| Claude Code | `claude --resume <id>`              |
| Codex       | `codex resume <id>`                 |
| Copilot CLI | `copilot --resume=<id>`             |

- **Otwórz w → Czat** opens Claude Code, Codex and Copilot CLI sessions as an in-app chat instead of a pane. The chat
  keeps the session id, so your next message continues that session through the agent's headless resume, without edit
  rights until you allow them. The chat starts with a short note, not the earlier messages, and its title is the agent and
  the first eight characters of the id. The choice is remembered.
- **Earlier messages in the chat** are opt-in: turn on **Settings → Privacy and network → Wczytuj wcześniejsze
  wiadomości** (off by default). The app then reads the end of that one session file and shows the last 150 user and
  agent messages, each cut at 4000 characters. Tool calls and meta lines are skipped. The messages are saved with the chat on this
  computer, its title is the name or the first line of the session, and neither reaches the network or the logs.
- A session whose **folder no longer exists** is greyed out and says so. Nothing is started.
- An agent **without a resume command** says so, and `Enter` opens a new session of that agent in the folder instead.
  Today all three listed agents have one; the other agents the app knows have no list yet (the window names them), because
  their session files have not been checked on a machine where they are installed.
- The command is built from fixed parts and the session id. An id has to be a canonical UUID, the agent has to be one of
  the listed three and the session has to be in the list the app just read. The folder is the one found in the session
  file and must still be a folder. Nothing else from a session file ever reaches a command line.

## What is read

Skribly only reads these files and never writes into them (see also the [privacy sheet](../reference/privacy.md)).

| Agent       | Files                                                           |
| ----------- | --------------------------------------------------------------- |
| Claude Code | `<CLAUDE_CONFIG_DIR or ~/.claude>/projects/<folder>/<id>.jsonl` |
| Codex       | `<CODEX_HOME or ~/.codex>/sessions/YYYY/MM/DD/rollout-*.jsonl`  |
| Copilot CLI | `<COPILOT_HOME or ~/.copilot>/session-state/<id>/events.jsonl`  |

- Only the **first 256 KB** of each file is read, and for Claude Code the last 64 KB for the name of the session, so a huge session costs the same as a small one. From it the app takes
  the id, the start time, the folder, the branch and the first line of the first message you wrote. The list needs
  nothing more; the rest of a file is read only while you [search in messages](#searching-in-messages) or look at it in
  the [Agent work](agent-work.md) view.
- The end time is the time the file was last changed.
- The **first line** is cut to one plain line of 140 characters and is shown only in this window, in the list
  of the agent panel and in the Agent work view. It is not logged, not sent anywhere and not part of any command.
- **Tokens** come from the same reader as the [usage board](usage-board.md) and cover the last 14 days. An older session,
  or one whose files carry no token numbers, shows none, not a zero.
- Files that are broken, empty or not in the layout above are skipped.
