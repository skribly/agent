# Project profile

The project profile is `.skribly/project.json` in the root of a project. `agent-skills init` writes it, and the Agent
reads it so every task's `TASK.md` carries the project's own commands and conventions instead of leaving them to a
guess. The file follows the schema of `@skribly/core` (`schema/project.schema.json`, id
`https://core.skribly.pl/schemas/project.schema.json`). The Agent never writes it; whether the app should edit it is
not decided yet (#168).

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

`$schema` may name the schema. Other fields are allowed by the schema and ignored by the Agent.

## In the Agent

The profile comes from the repository, so it is read as untrusted data (`src/shared/project-profile.ts`,
`readProjectProfile` in `src/main/services/project-rules.ts`):

- The file is read only from inside the project. A `.skribly` folder or a `project.json` that is a link out of the
  project is skipped.
- Only the known fields with the right types are kept. Every string becomes one line of at most 300 characters, and
  lists are cut to 40 entries (notes to 20).
- A file that is not JSON, has another `version` than `1` or has no `name` gives no profile. The **Project profile**
  dialog then says that the profile file is not valid and skips it.
- `tracker` is kept only with an `http` or `https` URL and a `projectKey` of 1 to 10 upper-case letters or digits that
  starts with a letter.
- The reader does not check the lists of `packageManager` and `conventions.commitStyle`, nor the date format of
  `updatedAt`; a value off those lists is shown as written.

When a task starts, its `TASK.md` gets the section **Profil projektu (.skribly/project.json)** with the name, stack,
package manager, commands, base branch, commit style and notes of the profile, and the workflow file. The workflow
file is `.skribly/workflow.md` when it exists and `.tasks/workflow.md` otherwise, cut to 8,000
characters. **Skills** with a project open shows **Project profile**, a read-only dialog with the same content.

## Keeping the reader in step with core

The packed `@skribly/core` in `vendor/` ships neither the schema nor its `./project` module, so the reader keeps the
field names and the command list itself. `test/fixtures/core/project.schema.json` is a pinned copy of core's schema,
and `test/project-profile-schema.test.ts` fails when the fields, the commands or the tracker key pattern the reader
knows differ from that copy. Once the installed `@skribly/core` ships `schema/project.schema.json`, the test also fails
when the copy differs from it.
