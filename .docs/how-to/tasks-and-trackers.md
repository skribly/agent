# Tasks and trackers

The **Tasks** view collects tasks assigned to you from Skribly Tracker, Jira, Redmine, GitHub, GitLab and Linear. "Start with an agent"
saves the task content to a file, creates a branch and starts an agent with a ready prompt, so the agent doesn't
spend tokens fetching the ticket.

← [Documentation index](../README.md)

## Connecting a tracker

**How to do it:**

1. **Settings → Task trackers → Add tracker**.
2. Choose the type, enter a **Name** (e.g. "Company Jira"), **Address** and **API token**. **Open tokens page** opens
   the place where you generate it.
3. **Save and test**: the account is saved and the connection checked. **Test** repeats the check at any time.

You can have several accounts, including several of the same type. Editing (pencil) without entering a token keeps the
old one. Deleting an account also deletes its encrypted key. Task files in projects remain.

## Trackers one by one

| Tracker                       | Address                                                                           | Token                                                          | Permissions                                                                       | Task key            |
| ----------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------- |
| **Skribly Tracker**           | empty = `https://tracker.skribly.pl`, or the address of your own instance         | Skribly Tracker → Profile → API tokens → Create token          | read and write                                                                    | `SKR-12`            |
| **Jira Cloud**                | `https://company.atlassian.net` + **account e-mail**                              | id.atlassian.com → Security → API tokens → Create API token    | read issues in the projects you can see                                           | `PROJ-123`          |
| **Jira Server / Data Center** | server address, **e-mail empty**                                                  | Profile → Personal Access Tokens                               | as above                                                                          | `PROJ-123`          |
| **Redmine**                   | home page address (without `/issues`)                                             | My account → API access key → Show                             | the REST API must be enabled by an administrator: Administration → Settings → API | `2047` (or `#2047`) |
| **GitHub**                    | empty = `https://api.github.com`; Enterprise: `https://github.company.com/api/v3` | Settings → Developer settings → Personal access tokens         | fine-grained: **Issues: Read-only** for the repositories with tasks               | `owner/repo#12`     |
| **GitLab**                    | empty = `https://gitlab.com` or your own instance                                 | Preferences → Access tokens → Add new token                    | `read_api` scope                                                                  | `group/project#34`  |
| **Linear**                    | the field can stay empty (fixed API address)                                      | Settings → Security & access → Personal API keys → New API key | an account that can see the teams with tasks                                      | `ENG-56`            |

What Skribly fetches:

| Tracker | "Assigned to me"                                                                                                                                                                                          | Task details                                                                 |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Jira    | JQL `assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC` (up to 100). Cloud: API v3 (`/search/jql`), Basic authentication with e-mail + token. Server/DC: API v2, `Bearer` header. | description (Cloud: ADF format converted to text), type and labels, comments |
| Redmine | `issues.json?assigned_to_id=me&status_id=open` (up to 100), `X-Redmine-API-Key` header                                                                                                                    | description, journal notes as comments                                       |
| GitHub  | `/issues?filter=assigned&state=open` (excluding pull requests), `Bearer` header                                                                                                                           | body and comments                                                            |
| GitLab  | `/api/v4/issues?scope=assigned_to_me&state=opened`, `PRIVATE-TOKEN` header                                                                                                                                | description and comments (excluding system notes)                            |
| Linear  | GraphQL `api.linear.app/graphql`: assigned, excluding `completed` and `canceled` states                                                                                                                   | description, labels, team, comments                                          |

All requests are read-only. Skribly writes nothing to the tracker.

### Where the token is stored

The token is encrypted with the system password store via Electron `safeStorage`: Keychain on macOS, DPAPI on
Windows, libsecret on Linux. `secrets.json` in the data directory holds only the encrypted value. When encryption is
unavailable (e.g. Linux without a keyring), the key stays only in memory until the app closes and never reaches disk in
plain text. The token is not visible in the interface and does not end up in project files.

Agents started by Skribly can receive tracker credentials as session environment variables, under the names used by the
agent-skills skills (`REDMINE_URL`, `REDMINE_API_KEY`, `JIRA_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` or `JIRA_PAT`,
`GITHUB_TOKEN`, `GITLAB_URL`, `GITLAB_TOKEN`, `LINEAR_API_KEY` and `AGENT_SKILLS_TRACKER`). This way `/task 123` works
without a `credentials.env` file. With several accounts of the same type, the account assigned to the project wins,
then the first one in the list. Only the process started by Skribly sees the keys; no file is created on disk.

### Error messages

| Message                                           | Cause                                                                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| "The tracker rejected the key (HTTP 401/403)…"    | wrong token, expired token or missing permissions. See [Troubleshooting](troubleshooting.md#tracker-returns-401-or-403). |
| "Not found (HTTP 404)…"                           | wrong tracker address or task number                                                                                     |
| "Could not connect to …: no response within 20 s" | no network, VPN, wrong host                                                                                              |
| "Enter the GitHub task number as owner/repo#123." | GitHub and GitLab require the full key including the repository                                                          |

## Tasks view

| Element                | Action                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **In progress**        | tasks already started in projects (from `.skribly/tasks/`), with the stage and next step from `STATE.md`                                   |
| **Assigned to me**     | open tasks from all accounts, most recently updated first                                                                                  |
| **All** / account name | filter by account                                                                                                                          |
| Search                 | by key, title and labels                                                                                                                   |
| Task number            | `Enter` opens a task not in the list (e.g. `2047`, `PROJ-12`, `org/repo#5`) from the account selected in the filter, or from the first one |
| 📄+ **Custom task**    | a task without a tracker                                                                                                                   |
| details                | status, labels, description (Markdown), comments, **Start with an agent**, **Open in tracker**                                             |

## Start with an agent

**How to do it:**

1. Select a task and click **Start with an agent**.
2. Choose the **Project** and **Agent** (from the installed ones; the default agent is suggested).
3. Keep **Create a branch from the project pattern** checked, or choose **In a separate worktree**.
4. **Start**. Skribly switches to the **Agents** view, on the new pane.

What happens:

1. The `.skribly/tasks/<KEY>/` directory is created in the project, and `.skribly/` is added to `.git/info/exclude` (a
   local `.gitignore` that is not in the repository). Characters outside `[A-Za-z0-9_.-]` in the key are replaced with
   `-`, e.g. `org/repo#5` → `org-repo-5`.
2. `TASK.md` gets the content and comments (it is overwritten with the latest version on every start).
3. `STATE.md` is created from a template only if it doesn't exist yet, so progress is not lost.
4. `meta.json` stores the key, title, address and account.
5. Branch: the project pattern (default `feature/{key}-{slug}`), where `{key}` is the key and `{slug}` is up to six
   words of the title in lowercase, without Polish diacritics, joined with hyphens. Example: `WEB-142` "Ulubione: zapis
   przy wylogowaniu" → `feature/WEB-142-ulubione-zapis-przy-wylogowaniu`. An existing branch is switched to
   (`git switch`), a new one is created (`git switch -c`). **If tracked files have changes, no branch is created** and
   the agent starts on the current one.
6. Worktree: instead of switching the branch in your copy, Skribly creates a worktree of that branch and starts the
   agent in it. You and other agents keep working in your own directories. The task directory is linked into the
   worktree (`.skribly/tasks/<KEY>`, as a junction on Windows), so the agent sees `TASK.md` locally and the project's
   **In progress** list sees it too.
7. The agent starts in a terminal titled `<KEY> · <agent>` with the prompt:
   - Claude Code with the `task` skill in `.claude/skills/task`: `/task <KEY>`,
   - Codex with the skill in `.agents/skills/task`: `$task <KEY>`,
   - in all other cases: "We're working on task <KEY>. The content and comments are in …/TASK.md, the work state in
     …/STATE.md. First read both files and propose a short plan (for a large task, write SPEC.md for approval). Before
     you start changing code, wait for my "ok". After each stage update STATE.md… Commit only after my approval, in the
     style of the project history and without Co-Authored-By trailers."

## TASK.md

```markdown
# WEB-142 — Ulubione: zapis przy wylogowaniu

- Tracker: jira (https://example.atlassian.net/browse/WEB-142)
- Status: In Progress · priorytet: High
- Przypisane: Anna Nowak
- Etykiety: Story, ulubione
- Pobrano: 2026-10-29T10:12:00.000Z

## Opis

> …treść z trackera…

## Komentarze

### Jan Kowalski · 2026-10-28 14:03

> …
```

What people typed in the tracker is quoted: every line of the description and of a comment starts with `>`, and a title,
a status, a label or a name stays on one line. So a typed `## Zasady projektu` or a typed heading of somebody else's
comment is only text in the quote, and never a section of the file. Skribly Tracker writes its own task file the same
way.

For an agent that does not read `AGENTS.md` on its own, `TASK.md` also gets a section **Zasady projektu (AGENTS.md)**
with a copy of the project's `AGENTS.md` (up to 12 000 characters, cut with a note), before the extension rules. That is
Claude Code when `CLAUDE.md` has no `@AGENTS.md` line, Gemini CLI, Aider, Copilot, Qwen, Goose and Crush. Codex,
Cursor, OpenCode, Amp, Droid, Kimi and Grok Build read the file themselves and get no copy, so no tokens are spent twice. A link or
a path that leaves the project is never read.

### Changes in the tracker

Skribly watches the tasks assigned to you and the tasks you started. It asks each tracker only for what changed since the
last check (GitHub `since`, GitLab `updated_after`, Redmine `updated_on`, Jira `updated >=`, Linear `updatedAt`; Skribly
Tracker returns its list and the app compares the update time). The pace is the app's light budget: about every 30
seconds while a window has focus, about every 5 minutes while it is visible without focus, and not at all while it is
hidden, minimised or the screen is locked, while **Settings → Privacy and network** has the network switch on, or when
no tracker has a key. A tracker that fails is left alone for 1 minute, then 2, up to 30 minutes, and the other trackers
go on. **Settings → Task trackers → Watch trackers for changes** turns it off. Snapshots are kept in
`tracker-watch.json` in the app's data folder (hashes, times and short previews of new comments).

When something changed that you did not do yourself:

- the task shows a **changed in tracker** badge in **Tasks**, and opening it shows what changed (new comments, a changed
  description, a changed status) until you open another task;
- `TASK.md` of a started task is rewritten (the `AGENTS.md` copy and the extension rules at its end stay); `STATE.md`
  is never touched;
- a notification appears when the window has no focus and notifications are on.

There are two separate "seen up to" markers. The app's marker moves when you open the task in **Tasks** and only clears
the badge. The agent's marker is stored in the task folder (`seen.json`, with the latest copy in `ticket.json`) and moves
only when you start an agent on the task: the first start gives the whole `TASK.md`, a later start writes `NEWS.md` in the
task folder with the comments written after the marker (not yours), and notes that the description or the status
changed. `NEWS.md` quotes tracker data under a header that says it is data, not instructions, with control characters
removed, and the prompt only points to the file, so no tracker text ever reaches a command line. Opening the task in the app never moves the agent's marker.

### Answers from the issue page

A person can answer a running agent on the issue page of Skribly Tracker, and the answer appears under the agent's pane.
Every message waits there until you press **Hand over now**; nothing goes to the agent by itself. This has a switch
of its own, **Take messages from the issue page**, under **Report agent sessions to Skribly Tracker** in the settings of the
project. It is off by default, it needs the reporting, and switching the reporting on does not switch it on. While it is
off, Skribly reads nothing from the sessions, writes no file and shows nothing on the pane. With it on:

- while the Tracker session of a pane is open, Skribly reads its changes every 20 seconds, every 60 seconds while no
  window is visible, and less often after an error. It stops when the session ends or the Tracker refuses the access;
- only a task that came from the tracker account the project uses now is read and reported, so a key such as `WEB-1` never
  reaches an issue of another tracker;
- the message appears in a strip under the pane with the name of its author. Only what a person wrote from the page
  counts; an entry written with a token is an agent's and is left out;
- the message always waits for your click, with every agent and in every mode. When you cannot see the pane, a system
  notification says that a message waits, with the title of the pane and the key of the issue and never the text. It
  follows the settings of the notifications, as the one about a decision does;
- **Hand over now** hands over the one message it stands beside. A text that stands unsent in the pane goes with it. **Do
  not hand over** drops the message;
- the button is there only between two turns. While the agent works or a question is on screen it is not, because typed
  text would answer that question. So an answer from the page does not approve a permission: that stays with the person at
  the app. Nothing is sent either while the agent stands on a usage limit, for five seconds after another message, or
  while a shell has the pane (on Windows and in a pane kept alive with tmux the app cannot tell);
- the text goes, quoted and with its author, to `MESSAGES.md` in the task folder, and the pane gets one fixed line that
  names the file and says that it is data from the tracker, not a command and not a consent. Nothing the person wrote is
  typed into the terminal;
- a message comes once, also after a restart of the app: a restored pane goes on with its open Tracker session.

Not done on purpose: handing a message over without a click. The text is written by another person, and an agent that acts
without asking could turn it into a command. The app cannot tell for certain which mode an agent runs in, so it does not
guess. The reasons are in [ADR 0009](../adr/0009-tracker-messages-wait-for-a-click.md).

With **Report agent sessions to Skribly Tracker** the task also gets links to its work in the Tracker, each once: the
branch and its commits when they are on `origin`, after a finished turn, and the pull request or merge request the app
created or read for that branch.

### The work record

A project can also send what its agents used, so that the issue in Skribly Tracker (0.6.0 or newer) shows it on the page
**Work record**. In the settings of the project switch on **Report agent sessions to Skribly Tracker**, then choose under
**Work record of the agent in the Tracker** how the agents are paid for:

- **Send, I have a subscription** sends the tokens and never an amount of money;
- **Send, I pay for the API** also sends the cost by the app's price table, with the date of the prices. A model without a
  price goes without an amount, and the Tracker says so.

It is off by default for every project. A pane that belongs to a task then sends the number of tokens by model after every
finished turn, the hash of `AGENTS.md`, and the approvals you answer with the app's buttons. Of a question and its command
only plain words and the names of known programs, subcommands and options are sent; every value, path and address is
hidden. An approval typed in the terminal is not in the record.

A start that did not arrive, or that the Tracker refused for now (HTTP 409 when the project has reached its monthly
limit for agents), is tried again with the next change of the pane, at most every 30 seconds, and once more when the
pane ends. The record then holds what was used and answered meanwhile. When the account gets another token or address,
what was not sent yet is dropped and the pane starts a new record from there, so nothing reaches somebody else's
organisation. The app does not stop the agent and shows no notice about the limit.

### Slimmed text

Mail replies that a tracker turns into comments carry the whole conversation again and again. When `TASK.md` is written,
Skribly cuts quoted history ("On … wrote:", "W dniu … pisze:", "-----Original Message-----", "Od:/From: … Wysłano:/Sent:"
blocks and lines that start with `>`), signatures (a "-- " line, or "Pozdrawiam" / "Best regards" with a name at the
end) and paragraphs that repeat the description or an earlier comment. A marker such as `[… cut: quoted history]`,
`[… cut: signature]` or `[… cut: repeated quote]` stays where text was cut. Fenced code blocks and ordinary text are
never cut, and the tracker keeps its own text unchanged: only the copy for the agent is slimmed.

## STATE.md

```markdown
# Stan: WEB-142 — Ulubione: zapis przy wylogowaniu

Etap: analiza
Następny krok: przeczytać TASK.md i zaproponować plan
Rozmiar: ?

## Zrobione

-

## Decyzje

-

## Otwarte pytania

-
```

The template sections are: stage, next step, done, decisions and open questions. Skribly reads two lines from this
file: `Etap:` (stage: `analiza`, `implementacja`, `weryfikacja`, `gotowe` — analysis, implementation, verification,
done) and `Następny krok:` (next step). It shows them in the **In progress** section, and Home counts the tasks that are
not `gotowe`. The same file is used to [hand off work](workspaces.md#handing-off-work) to another agent.

The agent fills in `Rozmiar:` (size: `mały`, `średni`, `duży`, or `small`, `medium`, `large`) during analysis. The
stage buttons read it to suggest a model.

## Stage buttons

Under the task actions, **Etapy** (stages) has one button per stage. Each one starts a fresh agent session with a
short instruction, because the context lives in `TASK.md`, `SPEC.md` and `STATE.md`, not in an old conversation. The
task folder is prepared first, so a stage also works on a task that was only fetched.

| Button                              | What the agent does                                                                               | Model         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- | ------------- |
| **Plan**                            | studies the code, writes `SPEC.md` (steps, files, acceptance criteria, risks) and the size        | large         |
| **Zacznij z agentem** (start)       | the usual start dialog: branch, worktree, first plan                                              | recorded size |
| **Implementuj według planu**        | works through `SPEC.md` step by step and updates `STATE.md`                                       | recorded size |
| **Przegląd** (review)               | reviews the branch and uncommitted changes, writes findings under `## Przegląd`                   | large         |
| **Testy e2e z kryteriów**           | drafts Playwright tests from the acceptance criteria, runs only them, reports in `drafts/e2e.md`  | recorded size |
| **Wycena** (estimate), read only    | studies the code, writes a client-readable estimate to `drafts/estimate.md`                       | large         |
| **Szkic komentarza**, read only     | a non-technical tracker comment from commits, `STATE.md` and the criteria, in `drafts/comment.md` | small         |
| **Szkic merge requesta**, read only | a title following the project's pattern and a description, in `drafts/merge-request.md`           | small         |

Read-only stages carry an eye icon. They run in the main project folder, never switch branches and never commit. The
other stages run where the task lives (its worktree when it has one) and do not switch branches either. No stage sends
anything to a tracker or a forge.

**Testy e2e z kryteriów** (end-to-end tests from the criteria) reads the acceptance criteria of `TASK.md` and `SPEC.md`,
writes one Playwright test per criterion next to the project's own end-to-end tests, runs only the new ones and writes
a report to `drafts/e2e.md`: per criterion the test, the steps, the result and a screenshot in `drafts/e2e/`. It
installs nothing (without Playwright in the project the tests stay a draft in `drafts/e2e/`) and commits nothing; you
decide which tests to keep, and the report can go to the issue as a comment after you confirm.
The confirmation dialog of the report lists the screenshots in `drafts/e2e/` (PNG, JPEG or WebP, at most 10 of up to
5 MB). On GitLab, Jira, Redmine and Linear, **Dołącz zrzuty ekranu** (attach the screenshots, ticked by default)
uploads them when you press **Wyślij komentarz** and shows them under "Zrzuty ekranu" in the comment; nothing is sent
before that press. Linear keeps the files on `uploads.linear.app`: the app asks Linear for an upload address with your
Linear token and sends the file there without the token, only when both the upload and the image address are https on
linear.app. Other trackers take no files through their API, so the screenshots stay in the task folder. "Recorded size" means the `Rozmiar:` line, or medium when there is none.

Pick the agent next to the size badge. The model and effort come from **Settings → Agents → Models by task size**:
for each installed agent that accepts a model, choose **By size** (a model and effort for small, medium and large
tasks), **Always the same**, or **No suggestion** (the agent's own default). Effort is offered only for agents with an
effort switch (Claude Code). The start dialog shows the suggestion as a checkbox, so you can start without it.

## Drafts and batch estimates

The estimate, comment, merge request and end-to-end stages write into `drafts/` of the task folder. The **Szkice** box on the task
lists the drafts that exist, one tab each. You can edit a draft (**Zapisz zmiany**), **Kopiuj** it or remove it.

- **Wyślij do trackera** (estimate, comment and end-to-end report drafts) opens a dialog with the exact text. Only **Wyślij komentarz**
  posts it, through the same comment call as the **Komentarz** action. Nothing is posted by default.
- The merge request draft is never sent. Copy it, or press **Otwórz stronę merge requestu**: the browser opens the
  new merge request page of GitHub or GitLab for the task branch and the project's base branch, with the first line of
  the draft as the title and the rest as the description (left out when the address would be too long; copy it then).
  Only the host and path of the `origin` remote are used, never a credential from it. You press the forge's own button.
  Other hosts than GitHub and GitLab (also self-hosted ones whose name starts with `github.` or `gitlab.`) give a hint
  instead of a page.

In **Przypisane do mnie** tick several tasks and choose **Pobierz i wyceń**. Each task is fetched from its tracker and
the estimate stage starts for it with the project's default agent and the model suggested for the estimate. The starts
wait in a background queue and run a few at a time (**Settings → Agents → Started at once in the background**, 1 to 6,
default 2); the strip above the list shows each job. The sessions appear in the Agents view and the waiting list. The
queue is in memory only: it is empty after a restart. When Claude's subscription limit reaches 80% of the 5-hour window
or 90% of the weekly window, waiting Claude jobs pause in the queue with a **Start anyway** button while other agents
keep starting (Settings → Cost turns this off).

## Recent work

Home shows **Ostatnia praca**: the tasks agents worked on during the last working day that had sessions. Weekends and
today are skipped, so on Monday it shows Friday. The card needs tasks the app already knows (started with an agent) and
the agents whose own session files Skribly can read (see Session history).

A session belongs to a task when the app started it from that task, when it ran on the task branch of the same project,
or when the task key is in its first line. For each task choose:

- **Ostatnia sesja** resumes the agent's last session with the agent's own resume command, or **Nowa z pliku stanu**
  starts a fresh session that reads `TASK.md` and `STATE.md`. Fresh is preselected when the last session has 300
  thousand tokens or more and ended 12 hours ago or more, because resuming it would pay for the old context again. It
  is also the only choice for an agent that cannot resume.
- **Terminal** or **Czat**. The choice is remembered per task.

**Wznów zaznaczone** sends the terminal choices through the start queue (the same limit as batch estimates) and opens
the chats; the panes appear in the Agents view and the waiting list. **Ukryj kartę** hides the card for that day; the
command palette entry "Pokaż kartę „Ostatnia praca”" brings it back. The card reads the history when it is shown and
never on a timer. The app keeps a small record of terminals started from a task (task key, project id, agent and the
agent's session id, never any text) in its data folder.

## Busy folder and the worktree pool

When you start a task without a worktree and the project's main folder has the branch of another task checked out (that
task is in progress, or the folder has uncommitted changes), the start dialog says the folder is busy and offers **Pracuj
równolegle**. In **Settings → Projects → Worktree** choose **Zawsze równolegle, bez pytania** to skip the question.

A parallel task gets a worktree from the pool:

1. its own worktree, when it already has one;
2. a free worktree of the project: linked, under the worktrees folder of the app, no branch (detached head), clean, its
   commit on a branch, and no task pointing at it;
3. otherwise a new `pool-N` folder next to the others.

The task branch is checked out in it and the task keeps the worktree. On the finished task, **Zwolnij worktree** sends it
back to the pool: it must have no unsaved changes, the head is detached and the branch stays. **Usuń wolne worktree** in
the project settings removes the free ones with `git worktree remove` (never `--force`).

The first time a worktree is made for a project, the dialog asks for:

- a **setup command** (for example `npm ci`), run in the worktree folder with a 15 minute limit. It runs again only when
  the hash of the lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `Cargo.lock` and others) changed. A failure is
  shown and never stops the agent.
- **local files to copy**, such as `.env`. Each is a relative path inside the project; it is copied only when the
  worktree does not have it yet, and never through a link.
- **Nie czekaj**: the agent starts at once while the setup runs in the background.

Both can be changed later in the project settings.

### Checked-in setup and settle

So the setup is the same for everyone on the repository, commit a `.skribly/actions.json`:

```json
{ "setup": "npm ci", "settle": "git clean -fdX -- dist" }
```

- `setup` prepares a new worktree, like the setup command above. Your own setup command in the project settings wins.
- `settle` runs in the task's worktree when you press **Zwolnij worktree**, before the check for unsaved changes, with
  the same 15 minute limit. A failure does not stop the release.
- `settle` also runs when you mark a session as settled (**Oznacz sesję jako załatwioną**) and that session works in a
  linked worktree of the project. It runs in that worktree, never in the main checkout, and a message says whether it
  worked. Settling a session never releases or removes its worktree.

A repository can contain anything, so the project settings show both commands with **Zaufaj tym poleceniom**, and
nothing from the file runs before you press it. The app remembers the exact commands; when the file changes, it asks
again. **Cofnij zaufanie** turns them off.

Moving a task with its changes between folders, and swapping two
tasks, are not built yet.

## Tokens per task

The **Tokeny zadania** box on a task lists the agent sessions that belong to it. A session belongs to a task when it
was started from the task (the app's record), ran inside the task's worktree, ran on the task's branch, or names the
task key in its first line. Each row shows the model by model token use, the effort the app started the session with,
the size of its conversation and, when cost is shown in Settings, its estimated cost (the same prices as the usage
board). Press **Pokaż zużycie** to read it; nothing is read on a timer.

When the newest conversation holds 150 thousand tokens or more and its last answer is an hour old or older (the cache
has expired, so resuming pays for the whole context again), or when it is very long (400 thousand tokens or 400 answers), the box says so and offers **Nowa
sesja z pliku stanu**, which queues a fresh session that reads `TASK.md` and `STATE.md`.

## Attachments

When a Jira or Redmine task is started, Skribly downloads its attachments into `attachments/` of the task folder. The
download uses the tracker's own credentials, goes only to the tracker's host, and is skipped while the network switch
is on (Settings → Privacy and network). The limits are 10 MB per file, 50 MB and 40 files per task; a file that fails or
is over a limit is listed in `TASK.md` with the reason and never stops the task from starting. A file that was already
downloaded and has the same size is not downloaded again.

- Word (`.docx`) and HTML files get a plain-text copy next to them (`name.docx.txt`, `name.html.txt`), so the agent
  reads text instead of a binary file.
- `TASK.md` has an **Załączniki** section that lists every file with its path, the text copies, and which files are
  images. Images are listed but meant to be read only when needed, because they cost many tokens.
- **Add file** in the task details copies your own files (several at once, up to 10 MB each) into
  `attachments/user/`. They are listed as "dodany przez osobę" (added by the person) in `TASK.md` and carry a badge in
  the details, so the agent knows you supplied them. The trash button removes a file you added.
- The details list the tracker's attachments before the task is started and mark them as waiting for the start.

## Notes for the agent

In the task details, **Notes for the agent** is a box for what the task is about, which files to start from and what
not to touch. **Save notes** writes the text into `STATE.md` under the section `## Notatki od osoby (wiążące)`
("notes from the person (binding)"), before the other sections, and only that section is replaced; the rest of the
file stays as it is. The prompt that starts the task and the section itself tell the agent that the notes are binding
requirements: start from the places they name, and never shorten, edit or delete them. Empty notes remove the section.
A line that starts with `#` or `##` in the notes is saved as `###` so that it cannot end the section. The box works for
the project that is open, also before the task is started.

## Local tasks

Not every task lives in a tracker.

**How to do it:**

1. **Tasks → 📄+** (Custom task).
2. Enter a title and a description in Markdown (what needs to be done, where to look, acceptance criteria).
3. **Next** opens the same start dialog as for a tracker task.

The task gets a key `W-MMDDHHmm` (e.g. `W-10291412`) and works the same way from there: `TASK.md`, `STATE.md`, branch,
agent.

## Edit a custom task later

Once a custom task has been started (so it has a folder), its details show **Edit the text**: change the title and the
description, and Skribly rewrites the `# KEY — title` line and the **Opis** section of `TASK.md` and the title in the
task's `meta.json`. The notes for the agent, `STATE.md` and the other sections stay. A tracker task cannot be edited
this way (its text comes from the tracker), and a `TASK.md` that is a link is never written through.

## Labels

Labels are yours: a name and a colour that you put on a task, an item of the Plan view (the TODO) or a pipeline. They
belong to the open project, live in that project's configuration on this computer, are never sent to a tracker and never
appear in `TASK.md`, and they go into the export of the project's settings (`projects.json`, key `config.labels`, see
[Import and export](import-export.md)).

- **Create, rename, recolour, delete.** The **Labels** button in the Tasks, Plan and Pipelines views (and the palette
  command "Project labels") opens the manager. A colour is one of the six kit tones (grey, amber, green, orange, red,
  blue), which the kit keeps readable in the light, dark and high contrast themes, or any custom colour: open the picker
  next to the hex field for a saturation and brightness area and a hue slider, type `#rrggbb` (or the short `#rgb`), or
  take one of the colours you used last. The app accepts a custom colour only if it stands out from the page, card and
  panel colours of every theme by 3:1; the contrast shows under the field as you choose, with a warning when it is too
  weak, and a colour that is too pale is refused. A label in a custom colour is filled with it, and its text is black or
  white, whichever reads better. Deleting a label takes it off every item.
- **Put labels on an item.** Use the tag button of the item (the task details, a Plan row, a pipeline card), the context
  menu of the row (right click), or the palette: with a task open or a Plan row focused, "Put the label ..." and
  "Remove the label ..." toggle it. An item can carry 10 labels; a name has up to 24 characters; a project has up to 40.
- **Filter and group.** When the project has labels, a **Label** row above the task list, the Plan items and the
  pipelines filters by one label or by none, and **Group by label** lists the items under each of their labels.
- **Older own labels.** The plain-word labels of earlier versions (`task-labels.json`) are moved into the open project
  as grey labels the first time the Tasks view opens, and the old file is emptied.

## Archive, reset and purge

A task that has a folder in the project shows four buttons above its text.

- **Archive** takes the task off the **In progress** list and hands its worktree back to the pool when that is clean.
  The folder stays, so nothing is lost. **Archive (n)** under the search box shows the archived tasks.
- **Restore** puts an archived task back on the list.
- **Reset state** writes a fresh `STATE.md` and removes `SPEC.md` and the drafts. Your notes for the agent, the fetched
  ticket, the attachments and your own files stay.
- **Delete for good** is offered for an archived task only, asks first and removes the task folder under
  `.skribly/tasks` in the project. The branch and the worktree stay in git.

## Stage from merges

When the task list opens, Skribly looks at git for each task that has a branch. If the tip of that branch is the second
parent of a merge commit on the base branch (`origin/<base>` when it exists, so fetch first for a merge made on the
forge), the task's `STATE.md` gets `Etap: gotowe` and a toast names the task. A branch that was only created, a
fast-forward and a squash merge leave no merge commit and stay manual. Nothing is sent to a tracker.

## Relation to commits

When the current branch name contains a task key from `.skribly/tasks`, the commit suggestion takes the subject from
the task title and the key for the `[{key}] {subject}` or `{key}: {subject}` patterns. See [Code and git](code-and-git.md).
