# Pipelines

A pipeline is several agents (including ones from different vendors) working toward one goal: steps in the same stage
run in parallel, later stages wait for earlier ones, and results pass through a `handoff.md` file instead of through you.

← [Documentation index](../README.md)

## How it works

```mermaid
flowchart LR
  G[Goal] --> H[(handoff.md)]
  H --> S1[Stage 1: Planner · Claude]
  S1 -->|result appended| H
  H --> S2[Stage 2: Implementer · Codex]
  S2 -->|result appended| H
  H --> S3[Stage 3: Reviewer · Claude]
```

1. Skribly creates `.skribly/runs/<id>/handoff.md` in the project with a header and the goal (`.skribly/` is added to
   `.git/info/exclude`).
2. For each stage, in order, it starts all of the stage's steps at once. Each step is a headless agent in the project
   directory. It gets:
   - the step's role and prompt,
   - the goal of the whole job,
   - the current content of `handoff.md` (the last 16,000 characters),
   - a request for a concise answer, because it goes to the next agent.
3. When all steps of a stage are done, their answers are appended to `handoff.md` as `## Etap N: <role> (<agent>)`
   sections (stage N).
4. When a step fails (error and no answer), the run is **paused** (`paused`): the remaining steps wait, and nothing of
   that stage goes into `handoff.md`. **Wznów** (Resume) runs the failed step again and carries on.
5. **Stop** interrupts the working agents; the pipeline ends with the `stopped` state.
6. The run is saved after every step with each finished step's result and a copy of the pipeline. A run that was still
   going when the app closed or crashed is paused on the next start, with its interrupted steps back to pending.
   Resuming carries on from the first stage that did not finish; finished steps keep their result and aren't run
   again, and editing the pipeline in the meantime doesn't change the run.

A step with **changes files** checked gets edit permissions (e.g. Claude `acceptEdits`, Codex `--full-auto`). Without
it, the step is read-only (Claude in `plan` mode, Codex with `--sandbox read-only`). The full table of flags is in
[chat mode](workspaces.md#chat-mode).

An agent doesn't get the predecessor's whole conversation, only its result. This saves tokens and lets you combine
agents from different vendors.

## Built-in pipelines

| Pipeline                      | Steps                                                                                                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Plan → implement → review** | 1: Planner (Claude, read-only) → 2: Implementer (Codex, changes files, runs checks) → 3: Reviewer (Claude, read-only: reviews `git diff` and suggests a commit message) |
| **Three audits in parallel**  | 1: Security (Claude), WCAG 2.2 AA accessibility (Gemini) and SEO (Codex) in parallel → 2: Coordinator (Claude) merges the results into one fix plan                     |
| **Fix, tests, docs**          | 1: Fix (Codex) → 2: Tests (Claude, runs only the tests affected by the change) → 3: Documentation (Gemini updates `.docs/` and the README)                              |

Built-in pipelines are shown until you save your own. From the first save on, the list comes from `pipelines.json` in
the data directory.

## Running

**How to do it:**

1. Open **Pipelines** (`⌘5`) and pick a pipeline on the left.
2. Select a project in the top bar.
3. Enter a goal, e.g. "Add report export to CSV with filters like in the table view", and press `Enter` or **Run**.
4. Progress is shown live on the graph. Click a node to see the step's prompt and its result.
5. **Show handoff.md** opens the handoff file in the file manager.

The run button is disabled when one of the pipeline's agents is missing; the "Not detected: …" message tells you whom
to install or change in the step. The last 30 runs are in the **Recent runs** section (`runs.json` in the data
directory).

### What a run uses

Under the goal, one line says about how many tokens one run of the pipeline uses and what that costs. The number is
measured, not guessed:

- The app keeps what every step used, as Claude Code and Codex report it at the end of the step. A finished run shows
  its own sum above its steps.
- The estimate is the average of the last five finished runs of each step. A step that has not run yet borrows the
  average of alike steps in your other pipelines (the same agent, and the same permission to change files), and the
  line says so.
- A step of an agent that reports no usage is named as **not measured**. Before the first run there is no number.
- Codex does not name its model, so its tokens have no price; the amount then has an asterisk.

## Custom pipeline

**How to do it:**

1. **+** (New pipeline) or **Duplicate** an existing one.
2. Give it a name and description.
3. Add steps. Each step has:

   | Field         | Meaning                                                        |
   | ------------- | -------------------------------------------------------------- |
   | Stage         | a number from 1; steps with the same number run in parallel    |
   | Role          | e.g. "Planner", "Tests"; goes into the prompt ("Your role: …") |
   | Agent         | which agent performs the step                                  |
   | changes files | whether the agent may edit files                               |
   | Prompt        | what it should do                                              |

4. **Save**. On the graph, every step of stage N connects to every step of stage N+1.

### Steps that change files at the same time

The steps of one stage work in the same project folder. When two or more of them may change files, one can overwrite the
work of the other, so the view names them above the graph and the editor above the list of steps. **Put them one after
another** leaves the first one where it is, with the steps that only read, gives each next one a stage of its own and
moves the later stages. You can also leave them together, for example when they work on different files.

While a pipeline runs, its steps are watched like your sessions: when a step changes a file that another step, chat or
terminal session changed at the same time, both get a warning sign, the details of the step name the file and the other
agent, and **Got it** puts it away. A step that keeps repeating a command that fails says so too, with **Stop the
pipeline**. The app reads this from the JSON stream of the agent, so it sees steps of Claude Code and Codex, and not a
file changed by a command. The rules are the
ones of [shared files and a failing command](session-tools.md#hear-about-shared-files-and-a-failing-command).

## Schedules

**Schedule** in the Pipelines view starts a pipeline, an agent or a stage of a task once, every day at an hour, or when a
new issue or pull request appears. It works only while a window of the app is open. When Claude's subscription limit
runs low (80% of the 5-hour window or 90% of the weekly window), a due Claude schedule or scheduled pipeline waits
without spending the run and offers **Start anyway**; in a pipeline you start yourself, the first stage starts at once
and later Claude steps wait until the limit resets or you press **Start anyway** (Settings → Cost turns this off).

A schedule can name a **check script**: one command that runs first, in the project folder, so a run without work starts
no agent and spends no tokens. Its exit code decides:

| Exit code     | What happens                                                |
| ------------- | ----------------------------------------------------------- |
| `0`           | there is work: the pipeline, agent or stage starts          |
| `1`           | no work: nothing starts, the next run asks again            |
| anything else | the script broke: nothing starts and a notification says so |

- `git diff --quiet`, `grep -q` and `test` already answer this way. For example
  `test -n "$(git log --since=yesterday --oneline)"` starts a daily review only when there were commits.
- The script has a minute; after that it counts as broken. The row of the schedule shows its last answer.
- For a new issue or pull request the variable `SKRIBLY_NEW_ITEMS` holds the new numbers, separated by spaces.
- The command runs in your shell (`cmd.exe` on Windows) with your permissions, like one you type in a terminal.

## Arranging the graph

Steps start in columns by stage. You can arrange them yourself:

- Drag a node to move it, and drag an edge of the selected node to resize it. Positions and sizes snap to a small grid.
- With a node focused (Tab), the arrow keys move it by one grid step and Shift with the arrow keys resizes it. Enter
  opens the step's details. Moves and resizes are announced politely for screen readers.
- **Reset layout** (the circular arrow in the toolbar) puts every node back to the computed place.

Moving or resizing a node only changes where it is drawn. It does not change the step's stage or the run order. The
layout is saved with the pipeline (the optional `layout` map in `pipelines.json`, step id to `x`, `y`, `width`,
`height`), so it survives a restart and run updates never discard it. A step without a saved position keeps the
computed place, so new steps appear where they always did.

Tips:

- To let two agents change files at the same time without meeting, start them outside a pipeline in
  [worktrees of their own](../reference/cli-and-mcp.md#parallel-worktrees).
- A final "reviewer" or "coordinator" step gathers the results into a single list for decision.
- Agents without a JSON mode (Gemini, OpenCode, Copilot, Aider) return plain text; that's enough for the handoff.
