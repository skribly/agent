# Usage cost

Skribly Agent shows what the tokens of your coding agents would cost next to the token counts: on the usage board, on
the token chart, on the dashboard, in the session toolbar, in the status bar and in the tray menu. It is an
**estimate** worked out on this computer, from the session files the agents already leave and a dated price table that
ships with the app. It needs no account, no key and no paid service, and it sends nothing anywhere.

← [Documentation index](../README.md)

## How the estimate is made

1. The [usage reader](usage-board.md) counts the four token kinds of every reply or request, with its model: input,
   output, cache write and cache read. For Claude Code it also keeps how much of the cache write went to the 1 hour
   cache, and for Copilot CLI the premium requests of each request.
2. The model name of the session file is looked up in the price table through an explicit list of names. A name that is
   not on the list has **no price**, and the interface says "no price" instead of guessing from a similar name. An
   amount with an asterisk (\*) has some tokens without a price.
3. Each kind is priced at the provider's standard price per million tokens. Cache writes use the price of their cache
   lifetime (Anthropic: 5 minutes or 1 hour; OpenAI: 30 minutes or 12 hours). Where a provider prices long prompts
   differently, every request whose prompt (input, cache write and cache read together) is over the threshold is
   priced at the long-context prices, request by request.
4. The amount is converted from USD to your currency and formatted in the interface language.

Hover or focus a cost (or press it) to see the breakdown by kind, the prices used with the date they were checked, which
prices are yours, the models without a price and the rate of your currency. The board also says once what cache reads
saved compared with sending the same tokens as plain input.

### The price table

The table is data in the repository (`src/shared/prices.ts`), copied by hand from the providers' own pricing pages; each
entry has the date it was checked and the URL of the page. The sources are the
[Anthropic pricing page](https://platform.claude.com/docs/en/about-claude/pricing) and the
[OpenAI pricing page](https://developers.openai.com/api/docs/pricing). **Settings → Cost → Model prices** shows the table
in force; you can change any price, add a model the table does not know (with the names it has in your session files),
and go back to the shipped prices for one model or for all.

### Copilot CLI

Copilot is not billed by tokens. Each request in its session files records a premium request multiplier (the `cost`
field, which GitHub's Copilot SDK documentation defines as the premium request multiplier of the call), and their sum is
the number of premium requests. By default the cost of Copilot is shown as **in the plan**. If you pay for premium
requests beyond your plan, type the price of one request in **Settings → Cost**, and Copilot's cost becomes the number
of premium requests times that price. Its tokens are still counted, never priced.

## Why it can differ from your bill

- **Subscriptions.** With Claude Pro or Max, a ChatGPT plan or Copilot you pay a monthly price, not per token. Switch on
  **I pay a subscription** for that agent: its cost is then labelled **API equivalent** and the plan's monthly price (you
  type it) stands beside it, so you can see whether the plan pays off.
- **What the files do not say.** Batch discounts, fast mode, data residency surcharges, cloud platforms (Bedrock,
  Vertex AI, Foundry), negotiated discounts, taxes, and server tools such as web search are not visible in the session
  files, so the standard first-party price is used.
- **What the files do not count.** Codex reports no cache writes; an agent that leaves no token numbers has no cost.
- **Prices change.** The shipped table has a date. A provider may change a price or end a promotion after it; an entry
  with a promotion says until when. Correct a price yourself in Settings when it changes before the app is updated.
- **Rounding and currency.** Amounts are rounded to the decimals you chose, and the rate of your currency is the one you
  typed or the European Central Bank's reference rate of the day shown.

## Settings → Cost

| Option                                                          | What it does                                                                                                                               |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Show cost                                                       | One switch for the whole app; off hides cost everywhere (on by default).                                                                   |
| Usage board, token chart, dashboard, session toolbar, tray menu | One switch per place.                                                                                                                      |
| Warn about a large prompt                                       | From how many tokens the message field says what a prompt will use (20,000 by default). Empty turns it off.                                |
| Currency                                                        | USD by default; EUR, PLN and other common codes, or any ISO 4217 code.                                                                     |
| Rate typed by hand                                              | How much of your currency one USD costs. Used when the ECB rate is off or does not list the currency.                                      |
| Daily ECB rate                                                  | Off by default. Downloads the free daily reference rates of the European Central Bank (no key), at most every 12 hours; the date is shown. |
| Decimal places                                                  | 0 to 4 digits after the decimal point.                                                                                                     |
| Tiny amounts as "< 0.01"                                        | Shows that there is a cost smaller than the smallest step instead of a zero.                                                               |
| I pay a subscription (per agent)                                | Labels the cost as API equivalent and shows the plan and its monthly price beside it.                                                      |
| Copilot CLI: premium request price                              | Empty means in the plan; a price makes Copilot's cost premium requests times that price.                                                   |
| Budgets                                                         | Daily and monthly limits in your currency, in total and per agent. A quiet bar on the usage board shows each one.                          |
| Notify at 80% / at 100%                                         | One system notification per budget and day or month, each switchable. Nothing is ever blocked.                                             |
| Status bar                                                      | One switch for today's cost beside the agents that work and wait.                                                                          |
| Model prices                                                    | The table in force, your prices marked; edit, add a model, reset.                                                                          |

Amounts you type (budgets, plan prices, the premium request price) are in the currency you chose. Model prices are in
USD per million tokens, as on the pricing pages.

## Where cost appears

- **Usage board**: a muted cost column next to the total of every row, the estimated cost of the period with the cache
  savings, a line per subscription, the budget bars, and cost columns in the CSV (`cost_input_<currency>`,
  `cost_output_…`, `cost_cache_write_…`, `cost_cache_read_…`, `cost_premium_requests_…`, `cost_total_…`; a cell is empty
  where there is no price). Rows can also be cut by model, so each price is visible.
- **Token chart**: a **Tokens / Cost** switch. In cost mode every kind counts, since each costs money.
- **Dashboard**: a card with today's cost and this month's.
- **Session toolbar**: the cost of the current Claude Code session in a terminal, from its transcript (for a very long
  session only its end is read, marked "≥"); in chat, the cost Claude Code reports itself.
- **Status bar**: today's cost beside the agents that work and wait, and a note at 80% and 100% of the daily budget. The
  panel behind it shows the budget bar. A day without a cost shows no amount.
- **Tray menu**: today's cost next to today's tokens.
- **Before a large message**: see below.
- **Pipelines**: what one run uses, before you start it ([Pipelines](pipelines.md#what-a-run-uses)).

## Before a large message

When the message with its attached files is over the limit of **Warn about a large prompt**, a line above the message
field says about how many tokens it is, how many with the conversation so far, and the least it costs. It never blocks
sending.

- Text is counted as one token per four characters, and a picture as a fixed number of tokens. The number is rounded,
  and it differs a little from the count of the model.
- The cost is the price of reading the message once, with the conversation read from the cache. What the agent then
  reads in the project and writes comes on top, so the line says "at least".
- Folders, PDF files and archives are not counted; the line says how many there are.
- When the whole does not fit in the context window the agent reported, the line turns into a warning.
- The cost needs a model the app knows. Before the first answer of a chat with no model chosen there are only tokens.

## Subscription limits in the title bar

With a Claude or Codex subscription, the title bar shows how much of each limit window is used: one button per agent
with its most used window (for example `Claude 81%`), and the tooltip lists every window with the time it resets and
its pace: how many points the use is ahead of or behind an even use of the window's time, counted at the moment the
number was recorded (less than 5 points either way is an even pace). A small rising arrow on the button means that the
most used window runs ahead, so at this rate it ends before its reset. From 80% the number turns to the warning colour, at 100% to the error colour. The button opens Settings → Cost. The buttons
hide below 1100 px of window width, so the narrow title bar keeps its search and actions.

- **Claude Code** reports its 5-hour and weekly limits only to a status-line command. In Settings → Cost, **Install the
  recorder** sets `statusLine` in Claude Code's `settings.json` to a small script in the app's data folder, after a
  confirmation that names the file. The file is copied to `backups/plan-limits` first and edited in place, so your
  other keys and comments stay. If you already had a status line, it is remembered and the script runs it with the same
  input, so it keeps showing. The script saves only the percentages and reset times of the two windows
  (`limits/claude.json`), never a prompt, folder or session id. The numbers appear after the next Claude Code answer.
  **Remove the recorder** puts your previous status line back, unless you changed it by hand since, and deletes the
  script and the saved numbers. The script needs `node` on `PATH`.
- **Codex** writes its limits into every session file. After you allow reading its history (Settings → Privacy and
  network), the app reads the end of the newest session file; nothing is installed or written for Codex.

The numbers are read when the window opens, when it comes back to the front and every 3 minutes while it is visible;
nothing runs while the window is hidden. A window whose reset time has passed is not shown, and numbers older than six
hours are marked in the tooltip. The switch **Subscription limits in the title bar** turns the whole feature off. When
the recorded Claude limit reaches 80% of the 5-hour window or 90% of the weekly window, **Pause automatic work when
Claude's limit is low** (on by default) holds background starts in the queue, schedules and scheduled pipelines until
the limit resets, while letting you start any waiting item anyway. In a pipeline you start yourself, the first stage
starts at once and later Claude steps wait; other work started by hand never waits, and a record of the limits older
than six hours holds nothing.

## Privacy

The estimate reads only local files. The only network call is the optional ECB rate, listed in
[Privacy](../reference/privacy.md) and stopped by the switch "no network calls by the app".
