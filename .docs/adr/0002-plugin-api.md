---
status: accepted
date: 2026-11-20
decision-makers: the maintainers; proposed on 2026-11-19 with the first step of the extension API, accepted by the lead on 2026-11-20
---

# Extend the Agent through declared plugins, never through patches

## Context and Problem Statement

The "Extend the Agent" work lets a person ask one of their coding agents for a feature the app does not have: a view, a command, a settings section, a hook on tasks or the tracker, a pipeline step, an audit rule, a status item or a language. The result has to survive every update of the app, has to be reviewable before it runs, and must never be able to do more than the person allowed. How does a plugin talk to the app, and what does it have to declare first?

## Considered Options

- A typed manifest (`skribly-plugin.json`) with a fixed list of contribution kinds, declared permissions and a range of API versions, read by the app; plugin code runs outside the renderer and the main process and reaches the app only through a versioned API.
- Let plugins patch or monkey-patch the app's own source or bundle.
- Load plugin code straight into the renderer or the main process with full Node access.
- No plugins: every wish becomes a pull request to this repository.

## Decision Outcome

Chosen option: "A typed manifest with declared permissions and an API range", because it is the only option where an update of the app cannot break a plugin silently and where a plugin can do nothing it did not declare.

- The contract lives in `src/shared/plugin-api.ts` and is published later as `@skribly/agent-plugin` (types and helpers only, no runtime of its own). Version 1 of the API is `1.0.0`; a plugin names the versions it was built for (`^1.0`, `~1.0`, `>=1.0`, `1.0` or an exact version), and the app refuses a plugin whose range does not include its own version.
- The manifest names the plugin (`name`, `displayName`, `version`, `description`), its entry file (`main`, a `.js` or `.mjs` file inside the plugin folder) and what it contributes: `views`, `commands`, `settingsSections`, `taskHooks`, `trackerHooks`, `pipelineSteps`, `auditRules`, `statusItems` and `languages`. An unknown kind, a duplicate id or an empty manifest is refused, and every problem is listed at once.
- Permissions are declared, never inferred: `files` (paths inside the plugin's own folder or the project, read only unless `write` is set), `network` (host names, wildcards only for a subdomain) and `commands` (program names, no shell). Nothing runs until the person enables the plugin and grants each permission on the review page.
- Plugin code runs in its own process (an Electron utility process) with no Node integration in the app's windows; views render in a sandboxed frame. The app keeps the network allowlist of `src/main/services/network.ts` and the command rules of the agent guard; a plugin request outside its permissions is refused and logged.
- A plugin never changes files of the app. It lives under `extensions/<name>/` in the data folder with its own git repository, so every change is a commit that can be rolled back.

### Consequences

- Good, because the API version and the declared permissions are the whole surface a plugin can use, which a reviewer can read in plain words.
- Good, because updates of the app keep working plugins working within one major version, and refuse the others with a reason.
- Bad, because a new contribution kind needs a new minor version of the API and a change to this record.
- Bad, because a separate process per plugin costs memory; the loader may share one process between plugins of the same person later, behind the same permission checks.

### Confirmation

The unit tests of `test/plugin-api.test.ts` check a sample manifest of each kind, the permission rules and the version ranges, with type tests of the manifest shape. The loader step adds an e2e test where a sample plugin of each kind loads.

## More Information

This record was proposed with the first step only (the manifest, its validation and the version check) and accepted on 2026-11-20 after review. The loader, the utility process, the sandboxed views, the review page and the published package are later steps; a change to the contract they need is a new minor API version and an amendment here.
