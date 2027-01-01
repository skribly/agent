# Code and git

The **Code & git** view (`⌘4`) is the Monaco editor (the same one as in VS Code), changes and the index, branches, push
and pull, a history graph of all branches, and a commit message suggestion in your repository's style, without a
language model and without AI trailers.

← [Documentation index](../README.md)

The view applies to the project selected in the top bar and refreshes itself every 8 seconds, so agents' changes show
up in it.

## Files and editor

| Feature            | Details                                                                                                                                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| File tree          | files from git (tracked and untracked, excluding ignored ones). Outside a repository: a directory scan skipping `node_modules`, `.git`, `dist`, `out`, `build`, `.next`, `vendor`, `.venv`, `target` and similar. Limit of 20,000 files. |
| Editor             | Monaco with syntax highlighting and the theme from [Appearance](themes.md). Unsaved changes are marked with `•` next to the name.                                                                                                        |
| Save               | `⌘S` or **Save**                                                                                                                                                                                                                         |
| Large files        | files over 2 MB and binary files show "File is too large or binary"                                                                                                                                                                      |
| **Open in editor** | opens the file in the editor from **Settings → Editor & notifications** (VS Code, Cursor, Windsurf or the system app)                                                                                                                    |

Paths are guarded: reads and writes outside the project directory (`../`, absolute paths) are rejected.

### Tabs, quick open, search

| Feature                    | How                                                         | Details                                                                                                                                                                                                                                                                                    |
| -------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| File tabs                  | click a file, a diff or a search result                     | several files at once; the path above the editor (breadcrumbs) shows the directory in the tree                                                                                                                                                                                             |
| Markdown preview           | click a `.md` or `.markdown` file in the tree               | a rendered preview, with **Źródło** / **Podgląd** on the tab to switch to the source. A search result or a jump to a line still opens the source; a tab that is already open is left as it was. Mermaid blocks and LaTeX formulas are drawn.                                               |
| HTML preview               | click an `.html` or `.htm` file in the tree                 | a sandboxed rendered page, with **Źródło** / **Podgląd** on the tab. Scripts stay off until **Zezwól na skrypty**; they never run with the app's origin. Search or a jump to a line still opens the source.                                                                                |
| Close tab                  | `⌘W` (`Ctrl+W`) with focus in the editor                    | outside the editor the shortcut remains a window shortcut                                                                                                                                                                                                                                  |
| Quick open                 | `⌘P` (`Ctrl+P`)                                             | fuzzy file search by name; `↑` `↓` or `Ctrl+N` / `Ctrl+P`, `Enter`, `Esc`                                                                                                                                                                                                                  |
| Search in files            | `⌘⇧F` (`Ctrl+Shift+F`) or the 🔍 tab                        | text or regular expression, match case, file filter (`*.ts, src/**, !*.test.ts`); up to 2000 matches. Uses ripgrep from `PATH` or from a VS Code / Cursor / Windsurf / VSCodium installation; without it, scans files in Node (up to 1 MB, skipping `node_modules`, `dist`, `.venv` etc.). |
| Go to line                 | `Ctrl+G` or the cursor position in the bar below the editor |                                                                                                                                                                                                                                                                                            |
| Bottom terminal            | `` Ctrl+` `` or the terminal button                         | a shell in the project directory; not added to the Agents view layout                                                                                                                                                                                                                      |
| Reload after agent changes | automatic                                                   | the open file is polled for its modification time. Without unsaved changes of yours it reloads itself; with them, a **Reload** / **Keep mine** bar appears above the editor. A deleted file is marked too.                                                                                 |

On Windows and Linux, `Ctrl+P` and `Ctrl+G` with focus in the terminal belong to the shell.

### Agent on a selection

Select code (or nothing, then the whole file counts), right-click and choose an action from the **Agent:** group:

| Action                     | Prompt for the agent                                                 |
| -------------------------- | -------------------------------------------------------------------- |
| **Ask the agent…** (`⌘⇧I`) | your question about the selected code                                |
| **Explain**                | what this code does and why, without changing files                  |
| **Fix**                    | find and fix bugs, only what is necessary                            |
| **Write tests**            | tests following the project's conventions, then run them             |
| **Review**                 | code-review-style comments with line numbers, without changing files |

In the dialog you choose the target: a running agent pane or a new agent, adjust the prompt and send with `⌘Enter`.
The prompt includes the path and line range; a short snippet goes in the body. When the file has unsaved changes, the
code is pasted into the prompt (the agent can't see them on disk). The last chosen target is remembered.

To write about some lines in the project's chat instead, select them and press `Ctrl+Shift+Q`, or choose **Quote in the
chat** in the context menu or under **Agent**. The whole lines land in the message field of the agent panel, in a code
block under their path and line range, and you write your comment after them; without a selection it is the line of the
cursor. Nothing is sent. The same works in a diff, where lines of the old version are marked as old. Changes that are not
saved yet are marked too, and of a very long selection only the first 200 lines are quoted.

## Changes and the index

The **Changes** tab shows the branch, staged changes and working changes.

| Element                           | Action                                                                                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| letter next to a file             | `A` added, `M` modified, `D` deleted, `R` renamed, `U` untracked, `!` conflict                                                                        |
| click a file                      | side-by-side diff: **HEAD → index** for staged files, **index → disk** for working ones. An untracked file opens in the editor.                       |
| `+` / `−`                         | stage / unstage (also for all at once in the section header)                                                                                          |
| ↶ **Discard**                     | tracked files revert to their state in the index, **new files are deleted from disk**; the confirmation dialog lists both                             |
| **Edit**, **Stage** / **Unstage** | in the diff preview header                                                                                                                            |
| branch button                     | **Branches** dialog: new branch (`Enter` in the name field), switch to a local branch, switch to a remote branch (a local tracking branch is created) |
| ⤓                                 | `git pull --ff-only` (the tooltip shows how many commits there are to pull)                                                                           |
| ⤒ N                               | `git push -u origin HEAD`; N is the number of commits to push                                                                                         |

## Review a diff and send the notes to the agent

Open a diff (click a file in **Changes**) and write notes on it, then send them all to the agent of the session as one
message. Nothing is sent until you press **Send**, and the message is shown whole before it goes.

![Notes under a diff](../screenshots/code-review.jpg)

| Step               | How                                                                                                                                                                                                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Write a note       | select a line or a range in the diff and press `⌘⌥M` (`Ctrl+Alt+M`), or use **Add a note** above the diff, or the context menu **Note on the diff…**. Without a selection the line of the cursor is used. Type the text, `⌘Enter` keeps it, `Esc` drops it and returns the focus to the diff. |
| Which side         | a note in the right (new) column is about the new lines; a note in the left column is about the old version. A deleted file takes notes on its old lines. A binary file takes one note on the whole file and no lines.                                                                        |
| See all notes      | the **Review notes** list under the diff holds every note of the project, in the order the agent will read them: by file, then by line. Lines with a note are marked in the margin of the diff.                                                                                               |
| Edit, remove, jump | the pencil edits a note, the bin removes it, the arrow opens its file and puts the cursor on its first line. **Discard all** asks first.                                                                                                                                                      |
| Send               | **Send to the agent…** shows the message and the running sessions (the one in this project's folder is chosen first). The message goes through the same path as every other text sent to an agent, and the sent notes are removed.                                                            |

The message starts with the number of notes and files and one instruction, then one block per note: file name, line
range, the quoted lines in a fenced block and the note. File names with spaces, backticks or odd characters are written
so they cannot break the layout. Notes are kept in the app's own data folder per project until you send or discard them,
so they survive a restart. A project that is a session's worktree has its own list.

![The message before it is sent](../screenshots/code-review-send.jpg)

## Review every changed file on one page

**Review changes** (in the **Changes** panel, under the branch buttons) opens one page with the diff of every changed
file of the project, so you can go through a whole task without opening files one by one. The switch at the top picks the
scope: **Uncommitted** (the working tree and the index against `HEAD`, new files included) or **Into the merge request**
(everything since the merge base with the project's base branch, from the project's settings, falling back to `main` or
`master`, plus the uncommitted changes), **Last turn** (what changed in the folder since an agent last started working)
or **Between two points** ([below](#compare-two-commits-or-two-turns)).

| Step             | How                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mark a file      | tick **Reviewed** in the file's header; the file folds. The counter at the top reads "Reviewed: X of Y". A mark is stored per project with a fingerprint of that file's diff, so when the file changes again the mark is gone.                                                                                                                                               |
| Jump to the next | press `N` (outside a text field) or **Next unreviewed**. The page scrolls to the next file that is not reviewed, after the one you are on, and wraps around. Focus moves only when you press it.                                                                                                                                                                             |
| Write a note     | click a line number (shift-click another number on the same side for a range), or select text and press **Add a note to the selection** (`⌘⌥M` / `Ctrl+Alt+M`). Deleted lines take a note on the old version. A binary or deleted file also has **Note on the file**.                                                                                                        |
| Send or copy     | **Send to the agent…** opens the same dialog as the single diff: the running session of the current task comes first, then the one in this project's folder. With no session running, pick **New session** of an installed agent and the notes become its first prompt. **Copy to the clipboard** is always there, and **Copy notes** on the page copies without the dialog. |

The notes are the same ones the single-file diff writes, so both views show one list.

## Compare two commits or two turns

Choose **Between two points** on the review page. **From** and **To** each take one of three things:

| Point                    | What it is                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Now**                  | the folder as it is, with the uncommitted changes and new files                                                                                  |
| **Before the turn at …** | the folder as it was when an agent started a turn, in a terminal or in a chat. Two of them in a row show what the first of the two turns changed |
| a commit                 | one of the 300 newest commits of all branches, by its subject, short hash and time                                                               |

It starts with the commit before the newest one and **Now**. The button between the lists swaps them. When **From** is the
later point, additions show as deletions and a line under the lists says so. In the **History** panel, **Compare with
another point** on a chosen commit opens the page with that commit in **From**.

The start of a turn is kept as a git tree in the repository's own object store, without a commit, a branch or a change
to the index. The app remembers the 30 newest turns of a folder until it is closed; ignored files are not part of them.
Reviewed marks belong to the range on the page, so another range starts without them.

## See what a commit changed

Open **History** in the side panel and choose a commit in the graph. Under its subject, hash, author and parents the
panel lists the files it changed (`A` added, `M` modified, `D` deleted, `R` renamed). Click a file to open its diff in a
read-only tab. A commit is compared with its first parent, so a merge shows what it brought into its branch; the first
commit of a repository is compared with nothing. Everything is read from the local repository, nothing is fetched. A
list longer than 500 files is cut, with the number of the rest under it.

## Commit

**How to do it:**

1. Stage files.
2. **Suggest**: a message from the pattern, without a language model. Below the field you see the template, its
   source, the reasons for the chosen type and scope, and clickable alternatives.
3. Optionally **Agent**: a headless agent (the default one if it has a headless mode, otherwise the first available)
   gets the draft, the repository's own commit rules, the last 20 commit subjects and a summary of the staged diff, and
   returns a proposed message. It runs in read-only mode. The result is only a proposal in the message field: you edit
   it and confirm it with **Commit**. See [what the Agent button reads](#what-the-agent-button-reads).
4. **Commit** or `⌘Enter` (`Ctrl+Enter`) in the field. When nothing is staged, the **All + commit** button stages
   all changes, including untracked files, and commits.

The commit goes through `git commit -F -`, and the message is always stripped of AI trailers (including one typed by
hand).

## What the Agent button reads

The agent is asked for a Conventional Commit message in English, without any `Co-Authored-By`, `Signed-off-by` or
"Generated with" line. Any `Co-Authored-By` or "Generated with" line in the answer is removed before it reaches the
field, whoever it names, and so is a `Signed-off-by` line, unless you wrote that same line in the draft yourself. It is
given:

- **The repository's commit rules**, read from the project root: the commit related sections of `AGENTS.md`,
  `CLAUDE.md`, `CONTRIBUTING.md` (also `.github/CONTRIBUTING.md` and `docs/CONTRIBUTING.md`), a commitlint
  configuration (`commitlint.config.*`, `.commitlintrc*` or the `commitlint` key of `package.json`) and `.gitmessage`.
  A section counts when its heading mentions commits, Conventional Commits, git, the changelog or trailers; a file
  without such a heading contributes the lines that mention commits. Each source is cut to 1,800 characters and all
  together to 6,000. A file that is a link leaving the project, or larger than 256 KB, is not read.
- **The last 20 commit subjects** (merges excluded) as examples of the style in use.
- **A summary of the staged diff** that fits 12,000 characters. It starts with a statistics block that names every
  staged file with its status letter and added and removed lines. Hunks follow, file by file, source code first, then
  configuration, tests, documentation and generated or lock files, one hunk of each file before a second hunk of any.
  A note says how many hunks were left out. A file name is never dropped: only when the bare list of names is larger than
  the budget, the text is longer than it.

The Agent button reads this context through the same code that answers the `skribly_commit_rules` and
`skribly_staged_diff_summary` tools of [`skribly mcp`](../reference/cli-and-mcp.md#read-only-project-tools), so a coding
agent that calls those two tools sees exactly the text the commit box gives its agent, character for character.

## Commit suggestion algorithm

The suggestion costs zero tokens. A model is only needed for the **Agent** button, and even then it gets a ready draft.

```mermaid
flowchart TD
  H[last 80 non-merge subjects] --> S[style: template, language, capitalization]
  P[template from project settings] -->|takes precedence| T[template]
  S --> T
  F[staged files or all changes] --> TY[type]
  B[branch name] --> TY
  F --> Z[scope]
  B --> K[task key]
  L[task from .skribly/tasks] --> K
  L --> TE[subject]
  B --> TE
  F --> TE
  T & TY & Z & K & TE --> M[message + reasons + alternatives]
```

### 1. Template

Skribly takes the last 80 subjects (excluding merges) and matches each against patterns:

| Kind                    | Template                     | Example from history                         |
| ----------------------- | ---------------------------- | -------------------------------------------- |
| Conventional with scope | `{type}({scope}): {subject}` | `feat(favorites): save favorites on logout`  |
| Conventional            | `{type}: {subject}`          | `fix: handle empty favorites`                |
| Hash number             | `#{key} - {subject}`         | `#2047 - Popraw eksport`, `#12: Fix crash`   |
| Key with colon          | `{key}: {subject}`           | `WEB-142: Zapis ulubionych` (colon optional) |
| Key in brackets         | `[{key}] {subject}`          | `[WEB-142] Zapis ulubionych`                 |
| Plain                   | `{subject}`                  | `Popraw sortowanie linii`                    |

Both Conventional Commits variants count together against other styles. The scoped variant wins when it prevails or
ties. Template source:

- **from the project**: the **Commit template** field in **Settings → Projects**,
- **detected from history**: at least 5 commits; the reasons state what percentage of the history matches,
- **default**: not enough history.

### 2. Language and capitalization

- Language: Polish when more than 30% of subjects contain Polish characters or typical words ("dodano", "poprawka",
  "błąd"…). The project's **Commit language** field forces `pl` or `en`.
- Capitalization: the subject starts with a capital letter when that is the case in more than half of the history
  (counting the text after the key and type) or when the template contains `{key}`.

### 3. Type

The first matching rule:

| Rule                                                                                                                                                       | Type                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| branch starts with `feat`, `feature`, `fix`, `bugfix`, `hotfix`, `refactor`, `docs`, `chore`, `test`, `perf`, `ci`, `build` + `/` or `-`                   | from the branch (`feature` → `feat`, `bugfix`/`hotfix` → `fix`) |
| documentation only (`.md`, `.mdx`, `.rst`, `.txt`, `docs/`)                                                                                                | `docs`                                                          |
| tests only (`tests/`, `*.test.*`, `*.spec.*`, `test_*.py`, `*_test.go`)                                                                                    | `test`                                                          |
| CI only (`.github/workflows/`, `.gitlab-ci.yml`, `Jenkinsfile`)                                                                                            | `ci`                                                            |
| dependencies and build configuration only (`package.json`, lockfile, `requirements*.txt`, `pyproject.toml`, `Dockerfile`, `*.config.*`, `tsconfig*.json`…) | `build`                                                         |
| at least half of the files are new                                                                                                                         | `feat`                                                          |
| deletions only                                                                                                                                             | `refactor`                                                      |
| everything else                                                                                                                                            | `fix`                                                           |

### 4. Scope

- Monorepo: the common package from `packages/`, `apps/`, `libs/`, `services/` or `modules/`.
- One file: its name without the extension (up to 24 characters).
- Several files: the deepest common directory, skipping generic names (`src`, `app`, `lib`, `main`, `renderer`,
  `components`, `views`, `pages`, `resources`, `js`, `ts`).

### 5. Key and subject

- Key: from a started task whose key is in the branch name, or from the branch itself (`ABC-123` or a number with at
  least two digits, e.g. `feature/2047-eksport`). When the template requires a key and there is none, the reasons say so.
- Subject: the task title, then words from the last segment of the branch (at least two, excluding `feature`, `fix`,
  numbers), and as a last resort a description of the files ("zmiany w favorites, api i 3 innych" / "update favorites,
  api and 3 more").

The alternatives are always the same subject in the formats `{type}({scope})`, `{type}` and `#{key}` (when there is a
key) or plain.

**Example.** Branch `feature/WEB-142-zapis-ulubionych`, changed `src/favorites/store.ts` and `src/favorites/api.ts`, history
in `feat(scope): …` style in Polish → `feat(favorites): zapis ulubionych`.

## Hook without AI trailers

Agents like to append `Co-Authored-By: Claude …` or "🤖 Generated with Claude Code". Skribly removes them in two ways:

1. **Commits from the app** are always cleaned before being written.
2. **The `commit-msg` hook** (the **Hook without AI trailers** button at the bottom of the Changes tab) also cleans
   commits that agents make themselves in the terminal.

Lines removed:

- `Co-Authored-By:` with an agent name as a whole word (`claude`, `anthropic`, `openai`, `codex`, `copilot`, `cursor`,
  `gemini`, `aider`, `devin ai`), with the word `bot` or with a `noreply@` address,
- starting with `Generated with` / `Generated by` + an agent name,
- starting with 🤖.

The rest of the message stays unchanged. A human co-author whose surname contains "aider" (e.g. "Ali Haider") is not
removed, because names are matched as whole words.

Installation details:

| Detail                             | Value                                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| File                               | `<git-common-dir>/hooks/commit-msg`, so it also works in all of the repository's worktrees                         |
| Existing hook                      | moved to `commit-msg.przed-skribly` and called after the message is cleaned                                        |
| Reinstall                          | recognizes its own hook by the `# skribly: usuwa stopki agentów` marker and overwrites it                          |
| `core.hooksPath` (husky, lefthook) | git then reads hooks from another directory, so Skribly's hook won't run; add the cleanup to your own `commit-msg` |

## History

The **History** tab draws a graph of the last 300 commits from all branches, local and remote (`git log --all
--date-order`), with branch and tag labels. Clicking a commit shows its subject, hash, author, time, refs and parents.

## Base branch and patterns

| Project setting                                          | Used by                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Base branch                                              | base for new worktrees                                                         |
| Branch pattern `{key}`, `{slug}`                         | "Start with an agent"                                                          |
| Commit pattern `{type}`, `{scope}`, `{subject}`, `{key}` | commit suggestion                                                              |
| Commit language                                          | commit suggestion                                                              |
| Dev URL                                                  | preview browser and WCAG/SEO audits                                            |
| Checks                                                   | records the project's conventions (lint, types, tests) for preview and editing |

## Build artifacts of a pull request

**Pokaż artefakty** (Show artifacts) lists the files that the GitHub Actions workflows of a pull request left, such as a
build of the app or a test report. It is under the pull request bar of the changes panel and in the details of a pull
request in the pull requests panel. The list covers the 20 newest workflow runs of the last commit and is read through
`gh` only when you press the button. Each row has the name, the workflow, the size and the day it expires; the
download button opens it in the browser, where GitHub asks for your login. GitLab merge requests have no such list.

## Several GitHub accounts

When `gh` is signed in to more than one account, the app picks one for each repository, so you do not have to run
`gh auth switch`. It takes the account named like the owner of `origin`, then the active account if it can push there,
then another one that can push, and at last one that can only read. The pull requests panel and the bar for a new pull
request name the account. The choice covers the pull requests, issues and event schedules of a project; it is kept in
memory for five minutes, does not change the active account of `gh` and does not touch your git identity. If you set
`GH_TOKEN` yourself, or `gh` is too old to list its accounts as JSON, `gh` decides as before.

## Review tour for a pull request

In the pull requests panel, open a pull request and press **Poproś agenta o trasę**. Your default agent (or the first
installed one with a headless mode) reads the diff through `gh pr diff` without permission to edit and writes a short
ordered list of spots to check, risky ones first, following the project's review guide when there is one. A stop that
names a file the pull request does not touch is marked **poza tym pull requestem**. **Wklej do komentarza** puts the
tour in the review comment; nothing is posted until you send it.
