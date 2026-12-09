# Session tools

The small tools that keep a long session under control: park it, stash a draft, rewind, keep a goal, compact a large
context, see when a usage limit resets, watch a pull request, and the limits you or your team set for every session.

## Pin and snooze

- **Pin the session** puts it at the top of its list.
- **Snooze the session** hides it from the attention inbox and the "waiting for you" list **For an hour**, **Until
  tomorrow morning** or **For good**. The same menu clears a snooze.
- Pins and snoozes are kept in `session-park.json` in the app data folder and survive a restart.

## Stash a draft

1. With text or attachments in the chat composer, press **Stash draft** in the composer toolbar or `⌘S` (`Ctrl+S`).
2. To bring a draft back, press `⌘S` with the composer empty (the newest draft returns), or open the list of stashed
   drafts and pick one.

Drafts live in `chat-stash.json` in the app data folder, at most 100. Nothing in them reaches a model until you restore
a draft and send it. An empty draft cannot be stashed.

## Rewind to a message

On one of your messages in a chat, choose **Rewind to this message**. That prompt returns to the composer and the later
turns are dropped. The next send starts a new agent session with the remaining history.

When the app stored a git checkpoint as you sent that message and no other chat uses the same folder, **Rewind and
restore files** also resets the worktree to that commit (`git reset --hard`), after a confirmation. Changes made since
then are lost, so commit or stash anything you want to keep first.

## Keep a goal on a session

**Set a goal** above the composer and write the target once. An active goal is sent with every turn until you mark it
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

## Watch a pull request

1. In a chat with a project, press **Watch PR** in the composer toolbar.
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

## Remote view on the local network (read-only)

Settings → Sessions & control → **Remote view (read-only)** starts a small HTTP server on this computer's private
IPv4 addresses in the local network (10.x, 172.16–31.x, 192.168.x), on a random port. It never listens on every
interface or on a public address, and it answers only devices with a private or loopback address. The card lists one
link per address; open one on a phone or in a browser on the same network. If the computer moves to another network,
turn the view off and on again to get the new links. The page lists the chat threads and terminal panes; a chat shows its last messages, a pane its screen. It
refreshes every 4 seconds and speaks Polish when the browser asks for Polish first, otherwise English.

The view is the first part of remote control while the app is open. It only reads: it answers GET and HEAD and nothing
else, so a phone cannot send a message or answer an approval yet. Every link carries a random 32-byte token in its path,
so share the link only with people you trust. The pages travel as plain HTTP, not HTTPS, so anyone who can read the
traffic of the network can read the link: use the view only on a network you trust, such as your home Wi-Fi. More than
30 wrong links from one address in a minute are answered with 429 until the minute ends. A request whose `Host` header
is not an address or the host name of this computer, or that has an `Origin` header, is refused. The switch is not saved: the view is off at every start of the app
and stops when the app quits. It uses no Skribly cloud relay. The privacy sheet lists it under
[Privacy](../reference/privacy.md).
