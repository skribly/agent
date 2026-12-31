# Agent work

The **Agent work** view shows what the coding agents did: one day in a list, one session on a timeline, or two sessions
side by side. It reads the session files the agents write themselves, so it covers sessions started outside Skribly
Agent too.

← [Documentation index](../README.md)

## How to open it

- Open **Insights** in the sidebar and choose **Agent work**, or
- open the command palette (`⌘K` / `Ctrl+K`) and choose **Agent work**.

It reads when you open it, change the day, press **Refresh** or open a session. Nothing runs on a timer.

## A day

The arrows go to the day before and after; **Today** comes back. Above the list are the sums of the day: sessions, your
messages, changed files, commits, the agents' working time, tokens and, when cost is on, the cost.

| Group                   | What is in it                                                                    |
| ----------------------- | -------------------------------------------------------------------------------- |
| **Waiting for you**     | an open pane that asks for a decision or finished a turn you have not looked at  |
| **Working now**         | an open pane or chat in the middle of a turn                                     |
| **Ended with an error** | the last turn ended with an error of the agent or its service                    |
| **Stopped midway**      | the last turn has no final answer: it was interrupted, or the program was closed |
| **Finished**            | the agent answered the last message                                              |

**This project** and **All projects** choose whose sessions are listed. **Copy the summary** copies the day as Markdown,
for a stand-up note or a report. The numbers of a session are those of the chosen day only, so a session that ran over
midnight is counted on both days, each with its own part.

## The timeline of a session

Choose a session to see, from the first to the last:

- **Messages**: what you wrote,
- **Files**: what the agent changed, with added and removed lines where the agent's file says how many. Several changes
  of one file in a row are one line. A file of a project opens in the Code view,
- **Approvals**: what you allowed or refused, and what a setting refused,
- **Commits**: what was committed in the folder of the session while it worked.

Each kind can be hidden, and the search narrows the list to a word. Below the timeline is the last answer. A session that
is open has **Go to the pane**; one that is not can be resumed in a terminal.

## Two sessions side by side

Mark **Compare** on two sessions, also of two different days. The comparison shows the agent, the model, the state, the
working time, messages, files, commits, approvals, tokens and cost of the whole sessions, the files both changed and the
files only one did, and the last answer of each.

## How the numbers are counted

| Number       | How                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------- |
| Working time | the time inside turns; a pause of over 10 minutes inside a turn (a question left open, sleep) is left out   |
| Files        | only changes that succeeded, those of sub agents and of shell commands included when the agent records them |
| Approvals    | Claude Code records who allowed a command since late 2026; older files hold only the refusals               |
| Commits      | the reflog of the folder: a commit made while the session worked or up to 2 minutes later                   |
| Tokens, cost | as in [Usage and cost](usage-cost.md), for the last 14 days                                                 |

Two sessions that work in the same folder at the same time both show the commits of that time.

## Limits

- Claude Code, Codex and Copilot CLI, sessions of the last 90 days, at most the 500 newest. The other agents have no
  session file the app reads.
- Of a file over 64 MB only the end is read, and the timeline says so. One day reads at most 512 MB in 20 seconds; the
  view says how many sessions were left out.
- It needs the one-time consent per agent (Settings → Privacy and network), like the session history. Keys and tokens in
  texts are masked. Nothing is written to disk or sent anywhere.

The rules are in `src/shared/session-work.ts`, the reader in `src/main/services/session-work.ts`.
