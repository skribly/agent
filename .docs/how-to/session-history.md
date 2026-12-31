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
  rights until you allow them. The app still reads only the head of the file: the chat starts with a short note, not
  the earlier messages, and its title is the agent and the first eight characters of the id, never the first line. The
  choice is remembered.
- **Earlier messages in the chat** are opt-in: turn on **Settings → Privacy and network → Wczytuj wcześniejsze
  wiadomości** (off by default). The app then reads the end of that one session file and shows the last 40 user and
  agent messages, each cut at 4000 characters. Tool calls and meta lines are skipped. The messages stay in the chat
  window and never reach the network or the logs.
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

- Only the **first 256 KB** of each file is read, so a huge session costs the same as a small one. From it the app takes
  the id, the start time, the folder, the branch and the first line of the first message you wrote. The list needs
  nothing more; the rest of a file is read only while you [search in messages](#searching-in-messages) or look at it in
  the [Agent work](agent-work.md) view.
- The end time is the time the file was last changed.
- The **first line** is cut to one plain line of 140 characters and is shown only in this window and in the Agent work
  view. It is not logged, not sent anywhere and not part of any command.
- **Tokens** come from the same reader as the [usage board](usage-board.md) and cover the last 14 days. An older session,
  or one whose files carry no token numbers, shows none, not a zero.
- Files that are broken, empty or not in the layout above are skipped.
