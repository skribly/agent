---
status: proposed
date: 2026-12-26
decision-makers: repository owner
---

# A message from the issue page always waits for a click

## Context and Problem Statement

A person can answer a running agent on the issue page of Skribly Tracker, and the app shows the answer under the pane of
that agent. The text is written by somebody else than the person at the app. An agent that acts without asking can turn
it into edits and commands on this computer. Should the app hand such a message over by itself when the agent asks for
consent before it acts?

## Considered Options

1. Every message waits for **Hand over now** on the pane.
2. The app hands a message over by itself when the agent's own session file proves a mode that asks.

## Decision Outcome

Option 1, for every agent and every mode. Option 2 was built first and taken out before a release, because it has to guess the
state of another program, and each closed gap showed the next one:

- Codex with `on-request` in the `workspace-write` sandbox edits files and runs commands there without a question.
- The session file of a pane is often picked by folder and time, so another pane in the same folder can give the proof. An
  id reported by a hook can come from a second agent started inside the pane.
- On Windows and in a pane kept alive with tmux the app does not see that the agent ended and another one started.
- The mode recorded for a resumed session is the one of its last run, not of this one.
- Arguments, aliases and settings files can change the mode without a trace the app reads.

The button hands over one message, only between two turns (`readyForText` in `src/main/services/pty.ts`), and does not
approve a permission question.

## Consequences

- **Good:** A person stands between the text of somebody else and the agent, whatever the agent, its version or its mode.
- **Good:** The app reads no permission mode and follows no keys, which was more code than the feature itself.
- **Bad:** An answer written while nobody is at the app waits. A system notification says that a message waits.

### Confidence

High: the rule depends on nothing outside the app.

### Reopen when

- An agent offers a documented way to pass a message that it treats as untrusted data, and enforces that itself, or to ask a
  running session for its current mode. A mode read from a file or from the screen is not enough.

### Exit plan

Handing over is one function, `handOver` in `src/main/services/tracker-replies.ts`. An automatic path would call it from
the place that notes a new message. Nothing stored would change.

### Confirmation

`test/tracker-replies.test.ts` passes: a message waits through turns, restarts and an idle agent, and nothing is sent until
the button of that message is pressed.
