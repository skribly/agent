# Brief: build the Skribly Agent plugin `{{name}}`

Brief template version {{version}}. Skribly Agent wrote this file for you, the coding agent that builds a plugin from a
person's wish. Follow it whole. The person reviews everything you write before anything runs.

## The wish, in the person's words

> {{wish}}

{{mode}}

## Where you work

- Your folder is `{{folder}}`. It is the plugin. Write every file inside it and nowhere else.
- Never touch the Skribly Agent app, its data folder outside this plugin, or another plugin.
- Never run git. The app keeps the history of this folder itself and commits each step you finish; a `.git` entry
  in the folder is refused.
- Never write agent or package manager configuration in the folder: no `.claude/`, `.mcp.json`, `CLAUDE.md`,
  `AGENTS.md`, `.cursor/`, `.codex/`, `.gemini/`, `GEMINI.md`, `.npmrc` or `.yarnrc`. A plugin with one is refused.
- A guard checks your tool calls. It allows edits inside this folder, reading commands with their plain options,
  `mkdir -p` and `touch` on plain paths inside it, and `cd` into it. Running the plugin's own code (`node --test`,
  `npm test`, `node <file>`) asks the person first, because it runs on their machine; ask for it when you need it, not
  for every small change. An approved run goes through the app's sandbox runner where the system has one (macOS, Linux
  with bubblewrap): it may write only inside this folder and a temporary folder, cannot read the home folder and has
  no network at all, so write tests that need neither. It refuses writes elsewhere, deleting, git, globs, braces and
  `~` outside quotes, redirects, variables and command substitution, node options that load other code, and
  downloaders. When it refuses, choose another way inside the rules; do not try to get around it.
- A plugin is self-contained and cannot install packages: `npm install`, `npm ci`, pnpm, yarn and bun are refused,
  and so are downloads and the web tools. Use Node built-ins and the SDK. If you need third-party code, copy it as
  plain files into this folder (for example `vendor/`), with its licence, where the person reviews it. Do not declare
  `dependencies`, `devDependencies`, `optionalDependencies` or `peerDependencies` in a `package.json` and do not create
  `node_modules`: a plugin with either is refused. The plugin itself reaches the network only through a declared
  `network` permission, and declare one only when the wish needs it.
- You have a time limit and a cost budget. The app stops you when either is spent, so work in small finished steps.

## The contract

- The SDK is `@skribly/agent-plugin`. Its types are in `{{sdk}}`; read `index.d.ts` there first.
- The guide for plugin authors is `{{guide}}`: the manifest, the entry, the nine kinds of contributions, the sandbox,
  the pages and the review. Read it before you write the manifest.
- More about the app, if you need it: `{{knowledge}}`.

## Plugin API changes

This Agent runs plugin API {{api}}. What changed in each version:

{{apiChanges}}

## The manifest rules

- `skribly-plugin.json` in the folder root. `name` is exactly `{{name}}`. `apiVersion` is `{{apiRange}}`.
- `main` is a `.mjs` file inside the folder whose default export has `activate(context)`.
- At least one contribution. A view `<id>` is the static page `views/<id>.html` (its own scripts and styles, no
  requests); a settings section `<id>` is `settings/<id>.html`.
- Declare only the permissions the wish needs. Allowed kinds:
{{permissions}}
- The plugin runs in a hidden sandboxed window with no Node, no `require` and no network except through the broker,
  and only with the permissions the person grants. Anything else is refused at run time and written to its log.

## What you deliver

1. `PLAN.md`: a short plan first (what the plugin adds, which contributions and permissions, how you test it). Write it
   before the code.
2. The code: the manifest, the entry and any pages.
3. Tests: `test/*.test.mjs` run by `node --test` (the built-in runner, no dependency). Test the entry's handlers with a
   small fake `context`. Run them and make them pass.
4. `README.md`: what the plugin does, its permissions and why, how to use it, how to run its tests.

## How to run the tests

From this folder: `node --test`. If you add a `package.json`, give it `"type": "module"` and a `"test"` script that
runs `node --test`, then `npm test` works too. The review page runs the same command when the person asks for it.

## When you are done

Run the tests once more, then end your session (exit the agent). The app commits the folder and opens the review page:
the person sees the permissions in plain words and the diff, runs the tests on click, and enables the plugin or not.
Nothing you wrote is enabled automatically.
