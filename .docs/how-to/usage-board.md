# Usage board

The usage board shows how many tokens your coding agents used, per day, agent and project, for the last 7, 14 or 30
days. It reads only the session files the agents already leave on this computer. It needs no account and sends
nothing anywhere.

← [Documentation index](../README.md)

![The usage board for 14 days, by agent and project](../screenshots/usage-board.jpg)

## How to open it

1. Open the home view ("Pulpit").
2. In the token chart card press **Tablica** (Board).
3. Pick the period (7, 14 or 30 days). The first read of 30 days takes a few seconds; later reads only read what was
   appended.

The board reads files only while it is open, when you change the period and when you press **Refresh**. It has no timer,
so a closed board or a hidden window never reads anything. The in-memory index of the board is dropped five minutes
after the last request.

## Reading the table

- **Rows by**: switch Day, Agent, Model and Project on or off. Rows are added up over the dimensions that are off. At least one
  stays on.
- **The four kinds are always apart**: input, output, cache write and cache read. Cache read is far larger than the rest.
- **A dash (—)** marks a kind that an agent does not report (Codex's cache write field was always 0 and is not counted). It is not a zero, and the CSV leaves
  that cell empty.
- **The Total column** sums only the kinds that are switched on above the table, and the line under the table names
  them. Cache read is off at first.
- **Project** is the folder the session ran in, as the agent's own file records it. A folder inside a project you added
  to Skribly Agent is shown under that project's name; other folders (also worktrees outside the project) are shown by
  their folder name. A file that records no folder is shown as "No folder in the session file".
- Days follow your local time zone.

## Cost

When cost is on (**Settings → Cost**), a muted **Cost** column stands next to the total of every row, and the line
under the period gives the estimated cost of the period and what cache reads saved. Hover, focus or press an amount for
its breakdown by kind and the prices used with their date. A subscription you set shows its API equivalent beside the
plan's price, and every budget you set has a quiet bar. How the estimate is made, and why it can differ from your bill,
is in [Usage cost](usage-cost.md).

## What the board will not do

- It shows **no plan limits**: no file on this machine states them.
- Its cost is **an estimate** from a dated price table, never a bill; a model without a price says "no price".
- It **never guesses**. For every agent the app knows, the second table says what can be measured from its files:
  - **Measured**: the files carry token numbers and at least one record fell in the period.
  - **No records in this period**: the files are read, but nothing was recorded in the period. No row and no zero is shown.
  - **No data**: the agent leaves no token numbers in its files, or has not been checked. No number is shown, not even a zero.

The list of agents and what was found in each is in [Usage sources](../reference/usage-sources.md).

## Saving the table

**Save CSV** opens a save dialog and writes the rows you see, in the order you see them. The columns are `date`, `agent`,
`model`, `project` (only the dimensions that are on), `input`, `output`, `cache_write`, `cache_read` and a total column
whose name lists the kinds it sums, for example `total_input_plus_output_plus_cache_write`. When cost is shown, the
estimated cost follows in the chosen currency, by kind and in total (`cost_total_usd`, for example); a cell is empty
where there is no price. The file is UTF-8 with a byte order mark
so spreadsheets read the Polish letters. A text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets
a leading `'` so a spreadsheet does not run it as a formula.
