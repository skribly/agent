# Project profile

The project profile is `.skribly/project.json` in the root of a project. Skills and agents read it first, so they use
the project's own commands and conventions instead of guessing. The file follows the schema of `@skribly/core`
(`schema/project.schema.json`, id `https://core.skribly.pl/schemas/project.schema.json`); agent-skills writes it too,
and both write it the same way: `$schema` first, two-space indent, a final newline.

## Fields

| Field                        | Type                                                                                                             | Required |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------- |
| `version`                    | `1`                                                                                                              | yes      |
| `name`                       | text                                                                                                             | yes      |
| `description`                | text                                                                                                             | no       |
| `stack`                      | list of runtimes and platforms, such as `node`                                                                   | no       |
| `languages`                  | list, such as `typescript`                                                                                       | no       |
| `frameworks`                 | list, such as `react`                                                                                            | no       |
| `packageManager`             | one of npm, pnpm, yarn, bun, deno, composer, pip, uv, poetry, cargo, go, maven, gradle, dotnet, swift, other     | no       |
| `commands`                   | `install`, `dev`, `build`, `test`, `lint`, `typecheck`, `format`: each a shell command run from the project root | no       |
| `conventions.commitStyle`    | `conventional`, `gitmoji` or `free`                                                                              | no       |
| `conventions.commitLanguage` | language of commit messages, such as `en`                                                                        | no       |
| `conventions.codeLanguage`   | language of identifiers, comments and docs                                                                       | no       |
| `conventions.defaultBranch`  | the base branch                                                                                                  | no       |
| `conventions.notes`          | further rules in plain words                                                                                     | no       |
| `tracker`                    | `url` of the Tracker and `projectKey` (such as `WEB`)                                                            | no       |
| `updatedAt`                  | date and time of the last change                                                                                 | no       |

Other fields are kept as they are.

## In the app

**Skills** with a project open shows **Project profile**: the detected name, languages, frameworks, package manager and
commit style, the seven commands and the base branch. **Save profile** writes only the commands and the base branch
(an empty field removes it) and refuses a command with a line break or another control character, longer than 500
characters, or a base branch name git would not take. A project without a profile gets one named after its folder.

**Detect again** runs `agent-skills project --project <folder> --json` from the skills repository. agent-skills keeps
the last detection in `.skribly/project.detected.json` and refreshes only the values that still equal it, so a value
saved in the app counts as set by hand and stays. The app never writes that sidecar file.

The app never reads or writes the profile through a symbolic link: a `.skribly` folder or a `project.json` that is a
link is reported instead, because in a cloned repository it could point at any file. A file that is not JSON or has a
field off the schema is listed with the field, and the form waits until it is fixed or detected again.

`.tasks/workflow.md` holds the working conventions in words (branch and commit patterns, checks, tracker); the panel says
when the project has one. The task skill writes it from `tasks detect` (`--json` gives the same facts as one object).
