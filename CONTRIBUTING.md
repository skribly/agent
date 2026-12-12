# How to contribute

Thanks for wanting to help. Skribly Agent is an Electron app: the main process in `src/main/`, the preload bridge in
`src/preload/` and the interface (React) in `src/renderer/`. The full guide for developers is
[.docs/how-to/development.md](.docs/how-to/development.md).

## Quick start

```bash
git clone https://github.com/skribly/agent.git && cd agent
npm ci
npm run dev        # the app with hot reload of the interface
npm run check      # every gate: types, lint, format, unit tests, build and repository checks
npm run test:e2e   # the Playwright specs against a built app
```

Node.js 26 is required (`nvm use` reads `.nvmrc`).

The end-to-end specs open real Electron windows from the built app, so run `npm run build` first. On Linux without a
display (a server, a container, a remote shell) run them under a virtual one: `xvfb-run -a npm run test:e2e`. One spec
alone: `npx playwright test test/e2e/<name>.spec.ts`.

## How a change goes in

Every change, by a person or a coding agent, takes the same path:

1. **Issue.** Open one first, short and in English: the bug or the idea, and how to see it. One issue is one change.
2. **Branch.** From an up-to-date `develop`: `feat/…`, `fix/…`, `docs/…` or `chore/…`.
3. **Commits.** See below. Run `npm run check`, and `npm run test:e2e` for a change to the interface, before you push;
   everything must pass.
4. **Pull request into `develop`.** Title in Conventional Commit form, `Closes #<issue>` in the description, what
   changed, the commands you ran with their results, and anything left. A change that is not finished or not checked
   is opened as a draft. Keep it small: under about 600 changed lines, or split it into parts.
5. **Review.** Someone other than the author reviews every pull request: correctness, tests, security (no secret, no
   new dependency without a reason, no workflow or permission change) and the wording. Findings are fixed on the same
   branch. Nobody merges their own pull request unreviewed.
6. **Merge.** A maintainer merges with a merge commit (never squash, never rebase-merge) and deletes the branch.

## Rules

- **English for code, names, docs and commits.** Every text a person sees is in the language files
  (`src/renderer/src/i18n/`), with the same key in English and Polish.
- **One header comment per file** that says what the file is for, and no other comment
  (`node .tools/check-comments.mjs`).
- **Accessibility is part of the change:** keyboard use, visible focus, labels for every control and enough contrast.
  The interface is built to WCAG 2.2 AA as a target; `npm run test:e2e` runs axe on the main views.
- **Safety.** Nothing irreversible without the person's confirmation (a push, a merge, a deleted worktree). Secrets
  are stored with the system's secure storage and never printed or logged.

## Commits and pull requests

- Conventional Commits in English (`feat:`, `fix:`, `docs:` ...), one logical change each, without AI co-author
  trailers. Turn the guard on once per clone with `npm run setup`; it refuses such a message.
- Stage explicit paths (`git add <files>`), never `git add -A` across the repository. Never force push a shared
  branch.
- Work lands on `develop` through short branches; `main` only receives merges of `develop`, and a version tag on
  `main` builds the release.
- A pull request says what changed and how it was checked; the template lists the checks.

By contributing you agree that your work is published under the [MIT licence](LICENSE) of this repository, and that
you follow the [code of conduct](CODE_OF_CONDUCT.md).
