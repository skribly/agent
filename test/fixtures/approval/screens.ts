/*
 * Screens of agent sessions that wait for a decision, as the terminal shows them, for the approval parser tests: the
 * permission menus of Claude Code, Codex and Gemini CLI, the yes or no prompt of Aider, and screens that look similar but
 * must not give a button (an answered menu, a trust dialog, a menu with no "no", a working screen).
 */

export const CLAUDE_BASH = `
 ● I'll build the project to check the types.

╭──────────────────────────────────────────────────────────────────────────────╮
│ Bash command                                                                 │
│                                                                              │
│   npm run build                                                              │
│   Build the project                                                          │
│                                                                              │
│ Do you want to proceed?                                                      │
│ ❯ 1. Yes                                                                     │
│   2. Yes, and don't ask again for npm run build commands in /Users/me/board   │
│   3. No, and tell Claude what to do differently (esc)                        │
│                                                                              │
╰──────────────────────────────────────────────────────────────────────────────╯
   Esc to cancel · Tab to amend
`

export const CLAUDE_BASH_MOVED_CURSOR = CLAUDE_BASH.replace('│ ❯ 1. Yes ', '│   1. Yes ').replace(
  '│   3. No, and tell',
  '│ ❯ 3. No, and tell'
)

export const CLAUDE_OTHER_COMMAND = CLAUDE_BASH.replace('npm run build', 'rm -rf dist').replace(
  'Build the project',
  'Remove the build output'
)

export const CLAUDE_EDIT = `
╭──────────────────────────────────────────────────────────────────────────────╮
│ Edit file                                                                    │
│ ╭──────────────────────────────────────────────────────────────────────────╮ │
│ │ src/store/list.ts                                                        │ │
│ │                                                                          │ │
│ │   41   const total = items.reduce((sum, i) => sum + i.price, 0)          │ │
│ │   42 - return total                                                      │ │
│ │   42 + return Math.round(total * 100) / 100                              │ │
│ ╰──────────────────────────────────────────────────────────────────────────╯ │
│ Do you want to make this edit to list.ts?                                    │
│ ❯ 1. Yes                                                                     │
│   2. Yes, allow all edits during this session (shift+tab)                    │
│   3. No, and tell Claude what to do differently (esc)                        │
╰──────────────────────────────────────────────────────────────────────────────╯
`

export const CLAUDE_STATUSLINE = `${CLAUDE_BASH}
  Opus 4 · ctx 12%
`

export const CLAUDE_ANSWERED = `
╭──────────────────────────────────────────────────────────────────────────────╮
│ Bash command                                                                 │
│   npm run build                                                              │
│ Do you want to proceed?                                                      │
│ ❯ 1. Yes                                                                     │
│   2. Yes, and don't ask again for npm run build commands                     │
│   3. No, and tell Claude what to do differently (esc)                        │
╰──────────────────────────────────────────────────────────────────────────────╯

 ● Bash(npm run build)
   ⎿  > demo@1.0.0 build
      > tsc -p . && vite build
      vite v6.0.1 building for production...
      ✓ 142 modules transformed.
      dist/index.html                 0.46 kB
      dist/assets/index-DiwrgTda.js  143.4 kB

 ● The build passed. I will now run the tests.

 ✻ Running tests… (3s · esc to interrupt)
`

export const CLAUDE_TRUST = `
 Do you trust the files in this folder?

 /Users/me/board

 ❯ 1. Yes, proceed
   2. No, exit

 Enter to confirm · Esc to cancel
`

export const CLAUDE_WORKING = `
 ● Reading the list store.

 ✻ Thinking… (12s · ↑ 1.2k tokens · esc to interrupt)

╭────────────────────────────────────────────╮
│ >                                          │
╰────────────────────────────────────────────╯
`

export const CODEX_COMMAND = `
  Would you like to run the following command?

  Reason: this needs network access to reach the registry

  $ npm install --save-dev vitest

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for commands that start with \`npm install\` (p)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
`

export const CODEX_EDITS = `
  Would you like to make the following edits?

  Reason: update the price helper

  src/utils/price.ts (+3 -1)

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for these files (a)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
`

export const GEMINI_SHELL = `
╭──────────────────────────────────────────────────────────────────────────────╮
│ Shell Command                                                                │
│                                                                              │
│ Allow execution of: 'git status'?                                            │
│                                                                              │
│ ● 1. Allow once                                                              │
│   2. Allow for this session                                                  │
│   3. No, suggest changes (esc)                                               │
╰──────────────────────────────────────────────────────────────────────────────╯
`

export const AIDER_ADD = `
src/utils/price.ts
Add src/utils/price.ts to the chat? (Y)es/(N)o/(A)ll/(S)kip all/(D)on't ask again [Yes]:
`

export const NO_REFUSAL = `
 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, always
`

export const NOT_NUMBERED_FROM_ONE = `
 Do you want to proceed?
 ❯ 2. Yes
   3. No
`

export const QUESTION_WITHOUT_MENU = `
 Do you want to add a test for the empty list too?

 > 
`

export const CLAUDE_SUBAGENT_BASH = `
 ● Explore (Task)

╭──────────────────────────────────────────────────────────────────────────────╮
│ Bash command                                                                 │
│                                                                              │
│   git status                                                                 │
│   Show the working tree                                                      │
│                                                                              │
│ Do you want to proceed?                                                      │
│ ❯ 1. Yes                                                                     │
│   2. Yes, and don't ask again for git status commands in /Users/me/board      │
│   3. No, and tell Claude what to do differently (esc)                        │
│                                                                              │
╰──────────────────────────────────────────────────────────────────────────────╯
`

export const CLAUDE_SUBAGENT_NAMED = `
 Task: Reviewer
╭──────────────────────────────────────────────────────────────────────────────╮
│ Bash command                                                                 │
│   npm test                                                                   │
│                                                                              │
│ Do you want to proceed?                                                      │
│ ❯ 1. Yes                                                                     │
│   2. Yes, and don't ask again                                                │
│   3. No                                                                      │
╰──────────────────────────────────────────────────────────────────────────────╯
`

export const CLAUDE_SUBAGENT_IN_QUESTION = `
╭──────────────────────────────────────────────────────────────────────────────╮
│ Bash command                                                                 │
│   rm -rf dist                                                                │
│                                                                              │
│ Do you want to allow the Explore subagent to proceed?                        │
│ ❯ 1. Yes                                                                     │
│   2. Yes, and don't ask again                                                │
│   3. No                                                                      │
╰──────────────────────────────────────────────────────────────────────────────╯
`
