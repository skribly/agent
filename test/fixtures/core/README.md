# Core's Tracker samples and project schema

The shared samples of the Tracker API v1 that `test/api/trackers-skribly.test.ts` runs against the Skribly tracker
adapter. The packed `@skribly/core` in `vendor/` does not ship core's tests, so they are copied here.

| File                  | Source in `skribly/core`                                                                             | Commit                                     |
| --------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `issue.ts`            | `test/fixtures/issue.ts`, unchanged                                                                  | `4951d1e58b5f3403e6df116a3298183ea7909d6d` |
| `samples.ts`          | the inline samples of `test/client.test.ts` 38-61                                                    | `4951d1e58b5f3403e6df116a3298183ea7909d6d` |
| `project.schema.json` | `schema/project.schema.json`, unchanged                                                              | `2f289413b260b70a48f58609b30aa9678fff9e3e` |
| `agent-sessions.json` | the inputs of the agent session routes in `openapi/tracker.v1.json`, without titles and descriptions | `fcafee14b33757a6fda13f7305857b474141872f` |

Refresh them together with the tarballs in `vendor/` and note the new commit here. When core's package ships its
fixtures, the test reads them from `node_modules/@skribly/core` and this folder goes.

`project.schema.json` is the schema that the project profile reader in `src/shared/project-profile.ts` follows, because
the packed core ships neither the schema nor its `./project` module. `test/project-profile-schema.test.ts` fails when
the fields, commands or tracker key pattern the reader knows differ from this copy, and, once the installed
`@skribly/core` ships `schema/project.schema.json`, when this copy differs from the installed one. After a new core
tarball in `vendor/`, copy the schema again and note the commit here.

`agent-sessions.json` keeps what the app sends about an agent session honest without a server:
`test/tracker-session-reporter.test.ts` checks every body it sees against these inputs, and fails on a field the API does
not name, since the Tracker would drop it without a word. When those routes change, copy the inputs again.
