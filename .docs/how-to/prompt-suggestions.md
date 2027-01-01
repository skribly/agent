# Prompt suggestions

While you type to an agent, the message field of the agent panel and of every chat pane suggests what to send: the
skills installed in the project, your saved prompts, and starters built from the folder the agent works in. Nothing is
sent until you press `Enter` on your own message; a suggestion only fills the field.

← [Documentation index](../README.md)

## What is suggested

| You type                                | The list shows                                                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| nothing (empty field) in a new chat     | starters for this folder, then your newest saved prompts                                                                     |
| `/` and a word                          | the [agent-skills](skills.md) skills installed in the project with their one-line description, then the agent's own commands |
| `:` and a name, anywhere in the message | the skills on this computer; taking one puts its **text** into the message (see below)                                       |
| any other line                          | your saved prompts whose name or text contains every word you typed; the prompts of the open project come first              |

- **Skills** come from the agent-skills CLI of the synced skills repository (`list --json` for the descriptions and
  `project list --project <folder> --json` for what is installed and not switched off). Without the CLI the skill
  folders installed in the project are read. The list is asked for on the first `/` and kept for two minutes. For
  Codex the skill is inserted as `$name`, for the other agents as `/name`. A skill replaces an agent command of the
  same name, because it carries the description.
- **The text of a skill.** A slash names a skill for the agent to load. A colon puts the words of the skill into the
  message, where you can cut and change them before you send, so it also works with an agent that knows no skills. The
  list holds the skills in the folder of the chat (`.claude/skills`, `.agents/skills` and the folders of the other
  agents) and then your personal ones in the home folder; a skill of the project wins over a personal one of the same
  name. The colon opens the list only at the start of a word, so a time such as `10:30` or an address opens nothing. The
  front matter is left out, and when the skill has more files, their folder is named under its text. Nothing is read
  before you type a colon.
- **Starters** appear when the empty field gets the focus. They use only what is on this computer:
  - **Resume task** when the folder belongs to a task (a pane of the task in the same folder, the task's worktree, or
    its branch checked out there). With the `task` skill installed it is `/task <key>`.
  - **Review the changes** and **Write the commit** when git reports changed files. With the `review` or `commit`
    skill installed they are that skill's command.
  - **Fix the failing check** when a shell pane in the same folder exited with an error, or a pipeline run of the
    project failed in the last day.
  - **Explain the open file** and **Write tests for the open file** when a file of this project is open in the Code
    view.
- A long text of several lines gets no list, so the arrow keys keep moving the caret.

## Keyboard

| Key                      | What it does                                                 |
| ------------------------ | ------------------------------------------------------------ |
| `↓` / `↑`                | mark the next or previous suggestion (from the end with `↑`) |
| `Tab` or `Enter`         | put the marked suggestion in the field                       |
| `Esc`                    | close the list; it comes back when the text changes          |
| `Enter` (nothing marked) | send the message as usual                                    |
| `Tab` (nothing marked)   | move the focus as usual                                      |

After a `/`, and after a `:` with at least two letters, the first suggestion is marked, so `Tab` or `Enter` takes it at
once. On an empty field, on free text and after a bare `:` nothing is marked until you press an arrow, so sending and
moving the focus work as before. The field keeps the focus the whole time (the WAI-ARIA combobox pattern: the field
points at the list and at the marked option), and a screen reader hears how many suggestions there are and which keys
work. The list fits a narrow window; long descriptions wrap there.

## Saved prompts

- **Save this prompt** (the bookmark with a plus in the toolbar under the field) saves what is in the field. Give it a
  name, or leave the name empty and the first line is used. **Only in project** keeps it to the open project;
  otherwise it is offered in every project.
- **Saved prompts** (the bookmark in the same toolbar, or Settings → Agents → **Saved prompts**) lists them: insert
  one, edit its name, text and scope, or delete it. Deleting asks once more in place.
- The library is part of the app's settings (`prompts.library` in `settings.json`), so it travels with the settings
  in an [export](import-export.md). It holds at most 300 prompts.

## Turning it off

Settings → Agents → **Prompt suggestions**. While it is off nothing is fetched for the list, and `/` shows the plain
list of the agent's commands as before. The saved prompts stay and can still be inserted from the toolbar.

## Suggest the next message, on request

After an agent answers in a chat, the lightbulb in the composer toolbar (**Podpowiedz następną wiadomość**) sends the
last six user and agent turns, each cut to 1500 characters, and the session goal when there is one, to a one-shot run
of the same agent (or your default agent with a headless mode) without permission to edit. Its one-line answer shows
above the empty composer as **Propozycja** with **Wstaw**, which puts it in the field, and a button to dismiss it.
Nothing is sent by itself, and nothing runs until you press the lightbulb. Tool output is not part of the request.
