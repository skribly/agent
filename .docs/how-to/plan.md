# Plan

The Plan view shows the plan a project keeps as Markdown checkboxes: a `TODO.md`, a `.docs/TODO.md`, a folder of step
files. It counts what is done and what is open per file and per heading, lists the open items with a search, and hands
an item to the Code view or to an agent. It only reads the files: it never ticks a box and never writes to a plan file.

← [Documentation index](../README.md)

![The Plan view with the totals, the files and the open items](../screenshots/plan.jpg)

## How to open it

- Open **Work** in the sidebar on the left and choose **Plan**, or
- open the command palette (`⌘K`) and choose **Plan**.

The view has no number shortcut: `⌘1` to `⌘9` stay with the first nine views.

## What counts as an item

An item is a list entry that starts with a checkbox:

```md
## Release 1.5

- [x] Move the favourites to the new time helpers
- [ ] Write the release notes
  - [ ] Ask for a review

1. [x] Numbered lists count too

> - [ ] So does a list in a quote
```

- `[ ]` is open; `[x]` and `[X]` are done. Bullets `-`, `*`, `+` and numbered lists (`1.` or `1)`) all count, at any
  depth.
- An item belongs to the nearest heading above it. A heading without items is left out.
- A line inside a fenced code block, an indented code block, an HTML comment or the front matter at the top of the file
  is not an item, even if it looks like one.
- A file that is not saved as UTF-8, or is larger than 4 MB, is listed with the reason instead of being guessed at.

## Where the view looks

By default the view reads these paths of the open project:

| Pattern              | What it finds                                        |
| -------------------- | ---------------------------------------------------- |
| `TODO.md`            | the to-do file at the top                            |
| `.docs/TODO.md`      | the to-do file of the docs folder                    |
| `.docs/plan/**/*.md` | every Markdown file of the plan folder, at any depth |
| `docs/plan/**/*.md`  | the same for a `docs` folder                         |

To change the list, press **Plan paths**. Write one pattern per line, relative to the project folder: `*` is any name
inside one folder, `**` is any number of folders. **Restore defaults** brings the list above back. The list is saved
in the project's settings.

A pattern that would leave the project folder (`../notes.md`, `/etc/…`, `~/…`, `C:\…`) is refused and named in the
view. A symbolic link that points out of the project folder is not followed. Folders such as `node_modules`, `.git`,
`dist` and `build` are skipped.

## Using the view

- **Totals** at the top: done, open and the number of plan files of the project, with a bar. The numbers are always
  written beside the bar.
- **Files and sections**: one row per file with its numbers. Open a file to see its headings; choosing a heading opens
  the file at that line in the Code view.
- **Open items**: every open item with its file, line and heading. Type in **Search the open items** to filter by text,
  file or heading, or pick one file in the list next to it.
- **Keyboard**: `Tab` reaches the search, the file list and the items. From the search `↓` goes to the first item; in
  the list `↑` and `↓` move between items and `Home` and `End` jump to the ends; `Enter` or `Space` opens the item in
  the Code view. `Esc` in the search clears it; `Esc` in a dialog closes it.

Each item has three actions:

| Action               | What happens                                                                                                                                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Click the item       | The Code view opens the file at the item's line.                                                                                                                                                                             |
| **Copy**             | The item's text goes to the clipboard.                                                                                                                                                                                       |
| **Hand to an agent** | A dialog shows a prompt with the item, its file, line and heading. Edit it, choose a running session of the project or a new session of an installed agent, then press **Send** (`⌘↩`). Nothing is sent before you press it. |

## When it updates

The view reloads by itself when a plan file changes on disk, for example after an agent ticked a box. Like the Code
view, it asks for the files' sizes and modification times every few seconds, and only while the window is visible and
focused; a hidden or minimised window asks for nothing. The refresh button next to **Plan paths** reloads at once.

## In the demo mode

The demo project `transit-board` has a `TODO.md` and three step files under `.docs/plan/`. Add `?demo=plan-empty` to the
demo address for a project without a plan, or `?demo=plan-error` for a read that fails.
