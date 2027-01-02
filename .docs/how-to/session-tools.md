# Session tools

The small tools that keep a long session under control: park it, stash a draft, rewind, keep a goal, compact a large
context, see when a usage limit resets, watch a pull request, and the limits you or your team set for every session.

## Pin and snooze

- **Pin the session** puts it at the top of its list.
- **Snooze the session** hides it from the attention inbox and the "waiting for you" list **For an hour**, **Until
  tomorrow morning** or **For good**. The same menu clears a snooze.
- Pins and snoozes are kept in `session-park.json` in the app data folder and survive a restart.

## Take a session action back

After you unpin, settle, snooze or archive a session, the message in the corner has **Undo** for ten seconds. It gives
the session back exactly what it had: the pin, the earlier snooze or no mark at all, and for a whole group each session
its own state. `F6` moves the focus to the message. Undo of a settled session takes the mark back; what the `settle`
command of the repository did in the worktree stays done. A session that was settled automatically shows no message.

## Archive a session

An archived session leaves the sidebar, the overview, the agent panel, the `@` list of the composer, the session
history and the remote view, and it takes no messages until you restore it.

1. Open the clock menu beside the session in the Agents view and choose **Move to the archive**, press the archive button
   beside a conversation in the list of the agent panel, or run **Move the current session to the archive** from the
   command palette. When the agent still works, the app asks first, because archiving stops it.
2. **Session archive** at the bottom of the sidebar (or in the command palette) opens the archive in place of the panes,
   with a search by title, agent, folder, project and note. Press a chat to read it; `Esc` goes back.
3. **Restore** opens the session where it was, with its pin, snooze, group, label and note. The bin deletes it from the archive
   after a confirmation.

- A chat stays in `chats.json` with its messages. A chat of the agent panel whose project was removed opens in the
  Agents view.
- A terminal session is a running program, so archiving closes it and keeps what is needed to resume it in
  `session-archive.json`; restoring starts the agent with its own resume command in the same folder. That works for a
  local session whose agent can resume and whose session id the app knows (see
  [resuming after restart](workspaces.md#resuming-after-restart)). For any other session the app says so and leaves it
  open. The text of a terminal session is not shown in the archive; it is in the agent's own history.
- Deleting a terminal session from the archive removes only the entry, so the session shows in the
  [session history](session-history.md) again. Deleting a chat removes its messages for good.

## Bookmark an answer

In a long chat, press **Bookmark** under an answer of the agent to find it again; press it once more to take the mark
back. While a chat has bookmarks, its header shows a button with their number. It lists the marked answers by their first
line, and picking one moves the conversation there. A chat read in the archive has the list too.

Bookmarks are saved with the chat in `chats.json` and are not sent to the agent. A bookmark goes away with its message: when
you rewind to an earlier message, or when the message is no longer among the last 200 that are kept after a restart.

## Save a conversation as Markdown

Press **Save the conversation as Markdown** in the header of a chat, or beside a chat you read in the archive, and choose
where to save the file. The button waits until the answer ends.

- The file holds the title, the project, the agent, the date, your messages and the answers. Tool steps, shell commands
  with their output and errors are left out. An attached file is named, but its content and its folder are not in the file.
- API keys in the shapes the app knows (see [Give a chat a secret](#give-a-chat-a-secret)) are masked, also in the title
  and the suggested file name. Read the file before you pass it on: a password in plain words is not recognised.
- After a restart the app keeps the last 200 messages of a chat, so the file holds at most those.
- The app writes the file only when you confirm the save dialog. A terminal session has no such button; its conversation
  is in the history of its agent.

## Settle a session automatically

A settled session leaves the attention inbox and the "waiting for you" list for good, until you send a message in that chat or open it again with the
same check-mark button. Settings → Sessions & control can set the mark for you; both settings are off by default:

- **Settle sessions without activity** (`settleAfterDays`: never, 1, 3, 7, 14 or 30 days). Activity is an agent's turn, a
  question or text you type. Opening a settled session again starts the count anew.
- **Settle sessions after the pull request is merged** (`settleMerged`). The app asks `gh` about the branch checked out in
  the session's folder every ten minutes, only while a window is visible and network calls are allowed. A base branch,
  an open pull request of the same branch and commits that are not part of the merged pull request never count.

Only an idle or ended agent session is settled. A session that works or asks, a pinned or snoozed one and a plain
terminal are left alone. The `settle` command of `.skribly/actions.json` runs only when you settle a session by hand.

## Be reminded about a session you left

A session in which nothing happened for three days, and which is neither pinned nor snoozed or settled, stands under
**Sessions you left** in the **Inbox** of the Agents view. The app says so once, with a button that opens the inbox, and
the Inbox button shows the number of these sessions while nobody waits for you.

- Press the session to go back to it. That counts as activity, so the days start anew.
- **Snooze** offers **Until tomorrow morning**, **For a week** and **For good**. When the snooze ends and nothing happened in
  the meantime, the session is on the list again.
- **Settled** marks it as finished work.

A question that you saw and did not answer is on this list too. A result you have not seen stays in the upper list. A chat
of the agent panel, a plain terminal and a session that works are never listed.

Settings → Sessions & control → **Remind about sessions you left** (`remindAfterDays`) sets 1, 3, 7, 14 or 30 days or
**Never**. The days are counted from the first start of a version that has the reminder, so older sessions do not come up
at once. The times are kept in `session-activity.json` in the app data folder, and nothing leaves the computer.

## Group sessions from several projects

1. In the sidebar of the Agents view, point at a session and press **Order and group of the session**.
2. Type a name under **New group** and press Enter, or pick a group you already have.

The session moves from its project to the group, above the projects. The header of a group folds it, and its buttons pin
the whole group, settle it (with the same trusted settle command as for one session), rename it or take it apart. Taking
a group apart closes nothing: its sessions go back under their projects. A group ends with its last session, and it is
kept in `session-park.json` too.

## Write a note on a session

1. In the sidebar of the Agents view, point at a session and press **Session label and note**.
2. Write why something was done, or what the session waits for (up to 500 characters), and press **Save the note**.

The row then shows a note sign; hover over it to read the note, or open the same menu to change or delete it. The note
goes with the session to the [archive](#archive-a-session), which shows it and searches it. It is kept in
`session-park.json`, is not sent to the agent, and API keys of a known shape are masked before it is saved.

## Order sessions by hand

In the sidebar of the Agents view, drag a session above or below another one in the same list. A list is one group, or
the sessions of one workspace that are in no group. A line shows where the session will land.

Without dragging:

- press `Alt+↑` or `Alt+↓` while a button of the session's row has the focus, or
- press **Order and group of the session** and choose **Move up** or **Move down**.

The order stays after a restart; it is kept in `session-park.json`. Pinned sessions stay at the top and snoozed or settled
ones at the bottom, each in their own chosen order, and a new session is added at the end. A session that joins or leaves
a group goes to the end of its new list. **Restore the default order** in the same menu forgets the order of that list.
The overview of all agents keeps its own order: the sessions that need you first.

## Give files to a session from its row

Drag files or a folder from the computer onto a session in the sidebar of the Agents view. The session opens and gets
them, also when its pane was not on screen:

- a chat attaches them to its composer, as if they were dropped there,
- an ACP agent gets their paths in its message field,
- an agent in a terminal gets their paths on its input line, without Enter. While it starts or waits for your answer the
  app adds nothing and says so.

Nothing is sent until you send it. A plain terminal and a session that has ended take no files.

## Open a session in its own window

Press **Open in its own window** in the header of a pane. The new window shows the terminal of that session (or its ACP
conversation), the approval bar and the toolbar, and beside them the files its folder changed. Press a file to see its
diff against the last commit, and **Back to the session** to return.

The main window shows a note in place of the pane, with **Show the window** and **Bring it back here**. Closing the window
does the same as bringing it back; the session keeps running. Closing the main window closes the session windows too, and
they do not open again after a restart. Chats of the agent panel cannot be opened this way.

## Stash a draft

1. With text or attachments in the chat composer, choose **Stash draft** in **…** (**More actions**) under the message field or press `⌘S` (`Ctrl+S`).
2. To bring a draft back, press `⌘S` with the composer empty (the newest draft returns), or open the list of stashed
   drafts and pick one.

Drafts live in `chat-stash.json` in the app data folder, at most 100. Nothing in them reaches a model until you restore
a draft and send it. An empty draft cannot be stashed.

## Give a chat a secret

An API key in a message ends up in the agent's history and in the saved chat. The composer keeps it out:

1. Paste text with a key in it. The key turns into a chip such as `$VAULT_GITHUB`, and only that name stays in the text.
   The same happens with lines quoted from a file, a diff or an answer, a saved or suggested prompt, a restored draft
   and a prompt put back by a rewind. A key you type yourself stays as typed.
2. Press the chip to check the masked value and change the name, then **Store and attach**. **Leave it in the text**
   puts the key back when it was not a secret. Sending or stashing the draft stores new chips by itself.
3. **Add a secret** in **…** (**More actions**) under the message field adds a secret by hand, attaches one stored earlier, or deletes it.

The value goes to the password store of the system and stays out of the window after that. Every message of the chat
starts the agent with its attached secrets as environment variables, so it can run
`GITHUB_TOKEN=$VAULT_GITHUB gh release list`. A value the agent repeats in its answer is shown as the name. Press **×** on
a chip to stop giving that secret to the chat.

- Every name starts with `VAULT_`, so a secret never replaces a variable the agent reads for itself.
- An agent with the variable can still use the value in any command it runs. Give a chat only what the task needs.
- A terminal session is a running program, so it does not get new variables; the chips are in the chat composer only.
- Codex can be set to leave names with `KEY`, `SECRET` or `TOKEN` out of the commands it runs
  (`shell_environment_policy` in its configuration). Choose a name without these words there.
- Only keys in a shape of a known service, a line such as `SOME_API_KEY=value`, a private key in PEM and the JSON file of a
  Google service account are recognised. The last two count as one secret each, also when their end was cut off.

### Text that goes to an agent without the composer

Some texts reach an agent from another place: code and review notes from the Code view, a plan item or a document, audit
findings, a guest's proposal, a message from Skribly Tracker, a saved prompt from the Extensions tab, the first prompt of
a new session, the broadcast field and the message field of an ACP pane. When such a text holds a key, nothing is sent
and a dialog names what was found, with the value masked. **Do not send** goes back to the text; **Send anyway** sends
this one text and is not remembered. Of a text longer than 200,000 characters only that much is checked, and the dialog
asks about it even when no key was found.

- A terminal is left alone. What you type or paste there goes straight to the program that runs in it, and changing it
  would break that program.
- Work that runs without you, such as a pipeline, a schedule or a review by a one-shot agent, does not ask. The same goes
  for the task files the app writes from a tracker, and for files an agent reads by itself.

## Rewind to a message

Under one of your messages in a chat, press **…** (**More message actions**) and choose **Rewind to this message**. That prompt returns to the composer and the later
turns are dropped. The next send starts a new agent session with the remaining history.

When the app stored a git checkpoint as you sent that message and no other chat uses the same folder, **Rewind and
restore files** also resets the worktree to that commit (`git reset --hard`), after a confirmation. Changes made since
then are lost, so commit or stash anything you want to keep first.

**Open a copy of this chat** in the same menu opens a second chat with a copy of the conversation up to that message. The first
chat stays as it is, and closing the copy does not change it.

## The bar under the message field

One row holds what every message needs: attach, the model, the permission mode and send. Everything else is in **…**
(**More actions**), sorted by what it works on: the message, the conversation, the project. **Steer mid-turn** is there
too. The model menu shows the version the agent reports, sets the effort on a scale of five bars, and **Another model…**
opens a field for a full model name.

## Let a second agent review

1. In a chat whose folder is a git repository, open **…** (**More actions**) under the message field and choose
   **Review by a second agent**.
2. Pick who reviews. Another agent than the author is offered first, and your choice is remembered.
3. Press **Review the changes**. The reviewer gets your messages, the goal and the diff since the base branch (or the
   uncommitted changes when nothing differs from it), without the keys found in it. A large diff is cut, and the
   reviewer reads the rest in the folder.
4. Leave out the remarks you do not agree with and press **Fix**. The rest goes to the author as a message.

There are at most five remarks, and each must say how something fails. The reviewer is asked not to change anything.
Antigravity has no read-only mode that answers this way, so the app compares the folder before and after and names the
files that changed. A review uses the limit of the agent that does it; closing the window stops it.

## Keep a goal on a session

Choose **Set a goal** in **…** (**More actions**) under the message field and write the target once. The goal stands above the field, with a menu of its own. An active goal is sent with every turn until you mark it
**Goal met**, pause it (**Goal paused**) or clear it.

## Compact a large context

- Settings → Agents → **Offer to compact from** (`compactAt`, 150,000 tokens by default, or never) shows a **Compact**
  button when an idle session reaches that size. A known context window also counts as large at 80% full.
- **Compact automatically** (`autoCompact`, off by default) types `/compact` by itself when a Claude Code turn ends above
  the threshold: once per session until the context falls below it again, and never while the agent works or asks,
  while you type in the pane, on a hidden pane, or after a usage-limit stop.

## See when a usage limit resets

When Claude Code or Codex stops on a usage limit, the bar of its terminal session shows a badge with the reset time read
from the bottom of the screen. The badge goes away once the agent works again.

Beside the badge, **Continue after the reset** makes the app type `Continue where you left off.` into the session one
minute after the reset time; the badge then shows that moment, and **Do not continue** takes the wish back. The app has
to stay open: the wish is not kept after a restart. Nothing is typed when the session asks a question, has moved on, or
you typed anything in the pane in the meantime. When the reset time cannot be read from the screen, or has passed, the
button reads **Continue now**.

## Hear about shared files and a failing command

The app warns about two things while there is still time to act. The warning sits above the message field, the session
gets a triangle in the sidebar, and a message with **Show** appears when you are looking at something else.

- **Another session is changing the same files right now.** Two sessions whose turns overlap in time changed the same
  file. The warning names the files and the other session, and **Show the other session** opens it. **Got it** puts these
  files away in both sessions; another shared file warns again. Sessions in separate worktrees never share a file.
- **The agent keeps repeating a command that fails.** The same command failed three times in a row with no file changed
  between, or six times in one turn in spite of the changes. **Stop the agent** ends the turn and leaves the session open
  (Esc in a terminal). **Let it go on** puts the warning away for this command until the next turn. A terminal or ACP
  session that is not on the screen also raises a system notification, with the same switches as a session that waits
  for a decision.

The app never stops an agent by itself.

What is watched: every chat and ACP session, the [steps of a pipeline](pipelines.md#steps-that-change-files-at-the-same-time)
that run Claude Code or Codex, and Claude Code and Codex in a terminal once you allow reading the history
of that agent (Settings → Privacy and network), because then the app reads the new lines of its session file. Not
watched: other agents in a terminal, sessions on another machine, and changes made by a command such as
`sed`. When two terminals run the same agent in the same folder, a failing command is reported only for the terminal
that shows it on its screen.

## Watch a pull request

1. In a chat with a project, choose **Watch PR** in **…** (**More actions**) under the message field.
2. Enter the pull request number or its link.

The chat gets a line each time the pull request changes. The app asks `gh` every 30 seconds, only while one of its
windows is visible and the app's network calls are not switched off (Settings → Privacy and network), and stops on merge, on close, or after ten checks in a row with no
change. A button per watched pull request stops it early.

## Concurrency pools

Settings → Agents → **Concurrency pools**: **Add a pool** with a name and a limit. A pipeline step with that name in
**Step pool (optional)** waits until fewer than the limit of steps or runs of the pool work, and the waiting ones start
in order. A pool name that is not configured has a limit of one. Stopping a run frees its places at once.

## Permission policy

A managed policy file caps permission modes and a few other agent settings for every project on a machine or in a team.
It is read from `policy.json` in the app data folder, `~/.skribly/policy.json` and `.skribly/policy.json` in the project
(or a parent folder up to the git root). The strictest cap wins, it is applied when a chat starts, and Settings cannot
loosen it. Settings → Command guard → **Permission policy** shows the effective caps and edits the machine file only.
The decision is in [ADR 0004](../adr/0004-managed-policy.md).

## Remote view on the local network

Settings → Sessions & control → **Remote view** starts a small HTTP server on this computer's private IPv4 addresses
in the local network (10.x, 172.16–31.x, 192.168.x), on a random port. It never listens on every interface or on a
public address, and it answers only devices with a private or loopback address. The card lists one link per address;
open one on a phone or in a browser on the same network. If the computer moves to another network, turn the view off
and on again to get the new links. The page lists the chat threads and terminal panes; a chat shows its last messages,
a pane its screen. The list refreshes every 4 seconds; a chat or a pane page has a refresh link instead, so a refresh
never clears a message you are typing. The pages speak Polish when the browser asks for Polish first, otherwise English.

**Control from the phone.** Sending and approving need a second switch on the same card, **Control from the phone**. It is off every
time the view starts; while it is off, the pages only read and a POST is refused. With it on, a chat page that is not
busy has a message box and **Send**. The message goes to the app window, which sends it the same way as the composer
(with the chat's goal and its permission mode), so anyone with the link can give the agents work: turn it on only
while you use it. The phone then sees the chat again with "Message sent to the agent". While the agent works, the form
is hidden and the page says so; when the app window is closed, the message is refused and the page says to open the
Skribly window on the computer.

**Answering an approval.** With **Control from the phone** on, when a terminal pane waits for an approval and the
prompt was read whole, the pane page shows the question, the command and the agent's own choices as buttons, except
"always" (do not ask again), which stays on the computer. The buttons carry the fingerprint of the prompt, and the
answer goes through the same check as the pane's own buttons (`guardAnswer`): if the screen changed in the meantime,
nothing is typed and the page says the question is no longer waiting. An approval whose command could not be read whole
offers no buttons, as on a notification. With the switch off, the page only says that the agent is waiting.

With viewing, sending and approving, the remote view covers **Remote control while the app is open**. Every link
carries a random 32-byte token in its path, so share the link only with people you trust. The pages travel as plain
HTTP, not HTTPS, so anyone who can read the traffic of the network can read the link: use the view only on a network
you trust, such as your home Wi-Fi. More than 30 wrong links from one address in a minute are answered with 429 until
the minute ends, and one address can send at most 30 forms a minute. A request whose `Host` header is not an address or
the host name of this computer is refused. GET and HEAD are refused when they carry an `Origin` header. The form POST
is accepted only from a page of this server: `Sec-Fetch-Site` must be `same-origin` when the browser sends it, and the
`Origin` header must equal the `Host`. The pages use the referrer policy `same-origin`, so their own form sends its
origin and the link with the token is not sent to another site. The switches are not saved: the view is off at every
start of the app and stops when the app quits. It uses no Skribly cloud relay. The privacy sheet lists it under
[Privacy](../reference/privacy.md).

## Share a thread with a guest, locally

**Udostępnij gościowi** in **…** (**More actions**) under the message field starts a guest link for that one chat thread.
If the remote view is off, the share runs the same local-network server on its own (the same private addresses, peer
check and limits), but it does not turn the remote view on: the remote-view links do not exist until you turn the view
on in Settings, so that server answers only the guest links. The chat shows the links (one per address of the local
network), a copy button and **Zakończ udostępnianie**. A guest link is `http://<lan-ip>:<port>/guest/<64-hex token>` and
has its own token, different from the remote-view links: it shows only that thread, never the list of chats and panes,
and it cannot send to the agent or answer an approval. The guest sees the whole thread, tool output included, so share
only a thread you are happy to show.

On the guest page, **Propose** sends a proposal to the person at the computer. The proposals appear below the
conversation of that chat as **Propozycja gościa** with **Wyślij** (sends it through the chat's own send) and
**Odrzuć**; nothing a guest proposes reaches the agent until you press **Wyślij**. At most 20 proposals wait for one
share. The proposal POST has the same same-origin check and the same limit of 30 forms a minute per address as the
other forms. Shares and proposals live in memory only: stopping the last share stops a server the remote view does not
use, and turning the remote view off or closing the app ends every share.
