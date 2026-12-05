# Core's Tracker samples

The shared samples of the Tracker API v1 that `test/api/trackers-skribly.test.ts` runs against the Skribly tracker
adapter. The packed `@skribly/core` in `vendor/` does not ship core's tests, so they are copied here.

| File         | Source in `skribly/core`                          | Commit                                     |
| ------------ | ------------------------------------------------- | ------------------------------------------ |
| `issue.ts`   | `test/fixtures/issue.ts`, unchanged               | `4951d1e58b5f3403e6df116a3298183ea7909d6d` |
| `samples.ts` | the inline samples of `test/client.test.ts` 38-61 | `4951d1e58b5f3403e6df116a3298183ea7909d6d` |

Refresh them together with the tarballs in `vendor/` and note the new commit here. When core's package ships its
fixtures, the test reads them from `node_modules/@skribly/core` and this folder goes.
