# Worktrees

The **Worktrees** view lists every git worktree of every project open in Skribly Agent in one place. People who run
many agents in parallel end up with dozens of worktrees; this view shows which ones are still in use, which ones have
work that is not saved anywhere else, and which ones can go.

← [Documentation index](../README.md)

![The Worktrees view with one tree opened](../screenshots/worktrees.jpg)

## How to open it

- Open **Work** in the sidebar and choose **Worktrees**, or
- open the command palette (`⌘K` / `Ctrl+K`) and choose **Worktrees**.

The view has no number shortcut: `⌘1` to `⌘9` stay with the first nine views. It reads the worktrees when it opens and
when you press **Refresh**; there is no timer.

## What a row shows

Rows are grouped by project. Each row is one entry of `git worktree list --porcelain`:

| Part                      | Meaning                                                                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Branch and folder         | The checked-out branch (or the commit, for a detached HEAD) and the folder, with your home folder shortened to `~`.          |
| **Main folder**           | The project's own folder (the main working tree).                                                                            |
| **Clean** / **3 changes** | Changed, staged and untracked files, counted by `git status`. **State unknown** when git could not read the tree.            |
| **Merged into main**      | The tree's HEAD is contained in the project's main branch (the **Base branch** of the project, local or on `origin`).        |
| `↑2 ↓0 origin/feature/x`  | Commits ahead of and behind the upstream. **No upstream** when the branch tracks nothing.                                    |
| `↑4 ↓1 main`              | Commits ahead of and behind the project's main branch.                                                                       |
| **Locked**                | The tree is locked with `git worktree lock`.                                                                                 |
| **Folder is gone**        | Git still lists the tree, but its folder does not exist (run `git worktree prune` yourself if you want it gone).             |
| Agent badge               | A pane of the app whose folder is this tree or a folder inside it. Panes on another machine and ended panes are not counted. |
| Last line                 | The subject of the last commit and how long ago it was made.                                                                 |

## Worktrees that will conflict

Agents that work side by side in their own worktrees do not see each other's changes, so two of them can change the same
lines and nobody notices before the merge. After the list is read, the view compares the trees of each project and shows
above the list the pairs that will conflict: both branches, the files, and a button to the session that works in either
tree. Both rows are marked with **Conflicts with** and the name of the other branch.

- Git merges the two trees on trial (`git merge-tree --write-tree`), so branches, the index and your folders stay as they
  are. This needs git 2.38 or newer; with an older one the view says so.
- Changes without a commit and new files count too. The main folder takes part when it holds work of its own.
- Only trees that changed a file of the same name are compared, at most 60 pairs in one project; the view says when some
  were left out.
- It compares the trees with each other. Whether a branch conflicts with the main branch you see when you update it.

## Filters and search

- **All**, **With changes**, **Merged** and **No agent** narrow the list.
- The search box looks in the branch, the folder, the project name, the last commit's subject and the pane names.

## Actions

Open a row (click it, or `Enter` / `Space` on it) to see its actions:

- **Show in the Code view.** The main folder switches the open project. A linked worktree is added to your projects the
  first time (once; adding the same folder again opens the same project) and opened in the Code view.
- **Start an agent here.** Opens the usual **New session** dialog of the Agents view on this tree, so you choose the
  agent, the name and the first message as always.
- **Copy path.** Copies the full folder path.
- **Remove worktree…** See below.

## Removing a worktree

Removing is offered only when all of these hold; otherwise the opened row lists what stands in the way:

- it is not the project's main folder, it is not locked and its folder exists;
- it has no changed, staged or untracked file;
- its branch is merged into the main branch, or it is pushed with nothing left to push (a detached HEAD must be merged);
- no pane of the app works in it or in a folder inside it.

The confirmation names the folder and the branch. Skribly then reads the list and the tree again, checks every rule
once more, and runs `git worktree remove <folder>` without `--force`. The branch and its commits always stay; nothing
else is pruned. Git runs with its arguments passed one by one, never through a shell, so a branch or folder with
spaces, quotes or `$( )` in its name is safe.

## Keyboard

| Key                   | Action                                                 |
| --------------------- | ------------------------------------------------------ |
| `↑` `↓`, `Home` `End` | Move between rows.                                     |
| `Enter`, `Space`      | Open or close a row.                                   |
| `Tab`                 | Move into the opened row's actions.                    |
| `Esc`                 | Close the opened row and return to it; close a dialog. |

## Privacy

The view runs only local `git` commands in your project folders; it makes no network call. The trial merge keeps its
temporary files in the system's folder for them and removes them at once. See the
[privacy sheet](../reference/privacy.md) (**Worktree folders**).

## Windows: panes in WSL

This is experimental: the setting shows only after **Settings → Experimental → Panes in WSL** is on
(`experimental.wslPanes`, off by default), and while that switch is off panes start in Windows.

On Windows, **Settings → Projects → WSL (Windows)** runs the panes of a project inside a WSL distribution. The shell and
the agent start through `wsl.exe -d <distribution> --cd <folder>`, where the folder is the project folder as WSL sees it
(`C:\code\app` becomes `/mnt/c/code/app`; a `\\wsl$\Ubuntu\home\me\app` folder uses that distribution and
`/home/me/app`). Leave the distribution empty for the default one. The agent has to be installed inside the distribution;
Skribly installs nothing there, and the agent start command is typed into the WSL shell as for an SSH machine. Git actions
of the app itself (status, diff, commit) keep running on Windows. This could not be tried on a real WSL while it was written,
so treat it as experimental.
