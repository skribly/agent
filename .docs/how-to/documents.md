# Documents

The Documents view shows the documentation a project keeps beside its code: the README, the changelog with its
unreleased part first, the `.docs/` and `docs/` folders as a tree, and the decision records of an `adr` folder as a
table. A file is shown as rendered Markdown, read only. You can search the titles and the text, open a file in the
Code view, copy its path, or hand it to an agent as a task.

← [Documentation index](../README.md)

![The Documents view with the tree on the left and a rendered page](../screenshots/documents.jpg)

## How to open it

- Open **Project** in the sidebar on the left and choose **Documents**, or
- open the command palette (`⌘K`) and choose **Documents**.

The view has no number shortcut: `⌘1` to `⌘9` stay with the first nine views.

## What it lists

| Entry           | Where it comes from                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| README          | `README.md` (or `README`, `readme.md`) at the top of the project                                          |
| Changelog       | `CHANGELOG.md`, `CHANGES.md` or `HISTORY.md` at the top; the `Unreleased` section is moved to the start   |
| Decisions (ADR) | the Markdown files of a folder named `adr` under `.docs/` or `docs/`, or `adr/` and `doc/adr/` at the top |
| `.docs/`        | every Markdown file of the folder, as a tree                                                              |
| `docs/`         | the same for a `docs` folder                                                                              |

Folders such as `node_modules`, `.git` and `build` are skipped, and a symbolic link is not followed. A very large
documentation set is cut at 800 files and the view says so.

### Decision records

**Decisions (ADR)** shows one row per record with its number, title, status and date. The view reads them from the
front matter at the top of the file:

```md
---
status: Accepted
date: 2026-03-14
---

# Keep the favourites in zustand
```

When there is no front matter it reads the number from the file name (`0007-…`, `ADR-12…`) or the title (`# 3. Use X`),
the status from a `Status:` line or a `## Status` section, and the date from a `Date:` line. Choose a title to open the
record.

## Reading a file

- Headings, lists, task lists, tables, code blocks, quotes and links are rendered. Nothing in the file can change: the
  task-list boxes are shown, not ticked.
- **LaTeX formulas** (`$…$`, `$$…$$`, a code block marked `math`) are [drawn](workspaces.md#formulas-in-answers); one
  with an error stays text.
- **Raw HTML is shown as text.** A `<script>`, an `onerror` attribute, an `<iframe>` or a `<style>` in a file is shown
  as the text it is and never runs. HTML comments are left out.
- **Links:** a link to another Markdown file of the project opens it in this view (also with a `#heading`); a link to
  another file of the project opens it in the Code view; a link inside the page (`#usage`) scrolls to that heading.
  Only an `https:` address opens, and it opens in your system browser. Every other link (`http:`, `javascript:`,
  `data:`, `file:`, `mailto:`, a path that leaves the project folder) is shown as dotted text that does nothing.
- **Images** load only from the project folder (PNG, JPEG, GIF, WebP, AVIF, SVG, up to 5 MB). An image from the web is
  never requested; its description is shown in brackets instead.
- A file that is not saved as UTF-8, or is larger than 2 MB, is not shown; the view says why.

The bar above the page has three actions:

| Action                    | What happens                                                                                                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Open in the Code view** | The file opens in the Code view's editor.                                                                                                                                                                                                              |
| **Copy path**             | The project-relative path goes to the clipboard.                                                                                                                                                                                                       |
| **Hand to an agent**      | A dialog shows a prompt that names the file and asks the agent to check it against the code. Edit it, choose a running session of the project or a new session of an installed agent, then press **Send** (`⌘↩`). Nothing is sent before you press it. |

## Searching

Type in **Search the documents**. The view looks in the titles and paths first, then in the text of every listed file,
and shows up to three matching lines per file with the line number. Choose a result to open the file, or the code
button beside it to open the file at that line in the Code view. `Esc` clears the search.

## Keyboard

- `Tab` moves between the search, the tree, the action buttons and the page.
- In the tree, `↑` and `↓` move, `Home` and `End` jump to the ends, `→` opens a folder (or moves into it), `←` closes it
  (or moves to its parent folder), and `Enter` or `Space` opens a file or a folder.
- From the search, `↓` goes to the first result; `↑` and `↓` move through the results and `Enter` opens one.
- `Esc` closes the hand-off dialog.

## When it updates

The view reloads the list and the open file by itself when a listed file changes. Like the Code view, it asks for the
files' sizes and modification times every few seconds, and only while the window is visible and focused. The refresh
button next to the title reloads at once.

## In the demo mode

The demo project `transit-board` has a README, a changelog, a `.docs/` folder with a how-to page, an API page with a
diagram and three decision records. Add `?demo=docs-empty` to the demo address for a project without documentation, or
`?demo=docs-error` for a read that fails.
