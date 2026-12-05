# Agent guard

The **Agent guard** (Settings, **Command guard**) makes your agents ask before a dangerous command and lets you pick
groups of commands each agent may run without asking. It is **off by default**. Until you turn it on and confirm the
list of files, Skribly writes nothing into the configuration of any agent.

← [Documentation index](../README.md)

## How to do it

1. Open **Settings → Command guard**.
2. Tick the agents to guard (Claude Code, Codex, OpenCode) and, for each, the groups that may run without asking:
   read and search, edit files, git, push, build and tests, or everything.
3. Press **Preview and turn on**. The dialog lists every file that will change, whether it is created or extended,
   and each entry that will be added.
4. Confirm with **Write to the files**. Skribly makes a copy of each existing file first, then writes.
5. To change the groups, change the ticks and press **Preview and apply changes**. To stop, turn the switch off or
   press **Uninstall**; both remove exactly the entries Skribly added.

## What the guard is, and is not

The guard is a best-effort safety net, not a sandbox. It asks for the commands it recognises, and it fails closed:
it also asks when a command word is not a plain literal (a variable, a substitution, a glob, a brace or `~`), when a
command starts with a shell construct it does not read (`for`, `case`, `function`, `coproc`, `source`, `.`, `eval`),
when a `git` command uses an option or subcommand it does not know (it may be an alias), or when `git -c` sets an
alias or a command-running option. For `git push` it reads bundled short flags (`-fu`) and abbreviated long options
(`--forc`). It cannot see what a script file or a program does inside, so keep your backups and your system limits.

## What always asks

Whatever you tick, even **Everything**: deleting files (`rm`, `rmdir`, `unlink`, `shred`, `git rm`, `find -delete`),
discarding git changes (`git reset --hard`, `git clean`, `git checkout --`, `git restore`, `git stash drop`,
`git branch -D`), rewriting history (`git push --force`, `git rebase`, `git commit --amend`, `filter-branch`),
wiping databases (`dropdb`, `redis-cli flushall`, `prisma migrate reset`, `DROP TABLE`), removing containers and volumes
(`docker rm`, `docker volume rm`, `docker system prune`, `compose down`, `kubectl delete`), killing processes (`kill`,
`killall`, `pkill`), publishing packages (`npm publish`, `cargo publish`, `twine upload`, `gh release create`), `sudo`
and recursive `chmod` / `chown`, piping a downloaded script into a shell (`curl … | sh`) and deleting files from inside
a script (`python -c` with `shutil.rmtree`, `node -e` with `fs.rmSync`). The list is in
`resources/hooks/guard-classify.mjs`.

## Exactly which files are written

| Agent       | File                                                                                 | What Skribly adds                                                                                    |
| ----------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Claude Code | `~/.claude/settings.json` (or `$CLAUDE_CONFIG_DIR/settings.json`)                    | Items in `permissions.ask` and `permissions.allow`, and one `hooks.PreToolUse` entry for `Bash`.     |
| Codex       | `~/.codex/rules/skribly.rules` (or `$CODEX_HOME/rules/skribly.rules`)                | The whole file, `prefix_rule(...)` with `decision = "prompt"` or `"allow"`. Experimental, see below. |
| OpenCode    | `~/.config/opencode/opencode.json` (or `$XDG_CONFIG_HOME/opencode/opencode.json[c]`) | Keys in `permission.bash` and `permission.edit`.                                                     |

Also in Skribly's own data folder: `agent-guard.json` (the ledger), `backups/agent-guard/<agent>-<time>.<ext>` (the
copy made before the first change) and `agent-guard/hooks/` (the two hook scripts, `skribly-guard.mjs` and
`guard-classify.mjs`). Cursor, Gemini CLI, Aider and Copilot CLI are not supported yet.

## How your own entries stay safe

- A JSON file is edited in place, so comments, formatting and every key Skribly does not manage stay as they were.
  A file that is not valid JSON is refused and left alone.
- The ledger records only the entries Skribly really added. A rule you already had is never recorded, so it is never
  changed or removed, even when it equals one Skribly would add. A key you set differently (for example
  `permission.edit`) is kept and reported as skipped.
- Turning a group off, applying again or uninstalling removes exactly the ledger entries that are still in the file
  with the value Skribly wrote. An entry you changed afterwards is left alone. A file that Skribly created is deleted
  on removal only when nothing else is left in it. A symbolic link (a dotfiles manager) is followed, not replaced.
- Codex: `skribly.rules` belongs to Skribly as a whole and is deleted on removal. Skribly refuses to overwrite a file of
  that name that it did not write. Your own `.rules` files are never touched.

## The hook (Claude Code)

Declarative rules cannot see `curl … | sh`, a command with a flag in an unusual place, or a deletion inside a script.
For these Skribly installs a `PreToolUse` hook: a small script run with the `node` on your PATH. It asks for a
confirmation (`permissionDecision: "ask"`) for a dangerous Bash command and prints nothing otherwise. Any error ends
with no decision, never with "allow". If `node` is not on PATH, only the declarative rules are written and the section
says so. Scripts that are run from a file (`python cleanup.py`) cannot be seen by the hook.

## Commands that cannot be allowed without asking

A prefix rule such as `Bash(git push:*)` also matches `git push origin --force`, and Claude Code and Codex have no way
to exclude the flag. So Skribly never writes a bare prefix allow for a command that has a dangerous form
(`git push`, `commit`, `branch`, `checkout`, `stash`): Claude Code gets exact rules only (`git push`,
`git push origin`, `git push origin HEAD`, `git push -u origin HEAD`, and the bare `git commit` and the like), Codex
gets none, and the preview says so. For Claude Code, **Everything** (`Bash`) is written only when the hook is
installed, because the hook is what asks for the dangerous forms; without `node` it is skipped. OpenCode orders
its rules so that the ask patterns win, and it keeps the allows.

## Notes per agent

- Claude Code: ask rules win over allow rules. Rules use the `Bash(prefix:*)` form.
- OpenCode: the last matching rule wins, so Skribly puts its allow entries before yours and its ask entries after, which
  keeps your own more specific rules in force and the dangerous asks on top.
- Codex: the format of `prefix_rule` follows the Codex execution policy documentation and was not checked against an
  installed Codex, so support is **experimental**: the Codex card shows only after **Settings → Experimental → Command guard
  for Codex** is on (`experimental.codexGuard`, off by default), and while it is off Codex is left out of every preview
  and apply. Rules written earlier still show, so they can be removed. Codex has no rule for file edits (the sandbox decides), so the
  **Edit files** group does not apply there, and **Everything** means all the command groups.

## Automation levels per project

**Settings → Projects → Agent automation** sets, for commit, push and merge, one of **Ask first** (the default),
**Do it without asking** and **Never**. The levels belong to the project and apply to every agent Skribly starts in it:

- The session gets the variable `SKRIBLY_AUTOMATION` (for example `commit=auto,push=never,merge=ask`), set only when a
  level differs from the default.
- A session that starts from a plain instruction gets one more sentence at its end that names the levels. A session
  that starts from a skill command (`/task …`, `$task …`) is left as it is, so the command keeps working.
- When the guard hook for Claude Code is installed, it reads the variable: `git commit`, `git push`, `git merge` and
  `gh pr merge` (also inside `bash -c` and `$(…)`) are refused at **Never** and asked about at **Ask first**, as soon
  as any level of the project was changed. The hook peels wrappers (`env`, `nohup`, `xargs`, `npx`), looks into `sh -c`,
  `eval` and `$(…)`, counts `git pull` as a merge and a commit and `git cherry-pick`, `revert` and `am` as a commit, and sees
  `gh api …/merge` as a merge. It also looks through `sudo` and `doas`, `gh api` merge calls, `python -c` and `node -e` payloads and nested `$(…)`. A command that cannot be read safely (a name
  only known when it runs, a git alias, too deep a nesting, an unbalanced `$(`) is **asked about**, not allowed, once any level of the project is set to
  "Never" or "Ask first". It is asked and not refused because the hook cannot prove it is a commit, push or merge. Other agents get the variable and the sentence, not a hard stop.

The hook script is a file the guard has already written into the data folder; its new content reaches Claude Code when
you apply the guard again from **Settings → Agent guard**.

## Other models through OpenCode

**Settings → Agent guard → Other models through OpenCode** adds an OpenAI-compatible provider to OpenCode's own
configuration (`opencode.json` or `opencode.jsonc` in `~/.config/opencode`, or under `XDG_CONFIG_HOME`). You give an
identifier, a name, the API address (`https://`; `http://` only for localhost), the name of the environment variable
that holds the key and the models. **Preview the change** shows the file and the exact entry; nothing is written until
you confirm. Skribly then copies the file to `backups/agent-guard` in its data folder and edits only `provider.<id>`,
keeping comments and every other key. The entry holds `{env:NAME}`, never the key: set `NAME` in your shell profile and
OpenCode panes started by Skribly inherit it. A provider you added by hand, or one with a literal key, is listed but
never replaced or removed. **Remove** deletes only an entry that Skribly wrote.
