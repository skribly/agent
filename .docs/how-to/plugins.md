# Plugins

A plugin adds something the Agent does not have: a command, a status item, a hook on tasks or the tracker, a pipeline
step, an audit rule, a view, a settings section or a language. It is a folder with a manifest and an ES module, it
runs in a hidden sandboxed window, and it can do only what its manifest declares and you granted. Nothing runs until
you enable it. The decisions behind this page are [ADR 0002](../adr/0002-plugin-api.md),
[ADR 0003](../adr/0003-plugin-code-in-a-sandboxed-renderer.md) and [ADR 0005](../adr/0005-extension-runtime-and-review.md).

← [Documentation index](../README.md)

## Where a plugin lives

`<data directory>/extensions/<name>/`, next to the store of the [Extensions](extensions.md) tab. The folder name is the
plugin's `name`. Your switches and grants are kept in `extensions/plugin-grants.json`, never in the plugin's folder.

```
extensions/sprint-panel/
  skribly-plugin.json     the manifest
  lib/index.mjs           the entry (main)
  views/sprint.html       the page of the view "sprint"
  settings/sprint.html    the page of the settings section "sprint"
  i18n/pl.json            texts for context.t in Polish
  data/                   what the plugin may write (declared with write)
```

## The manifest

```json
{
  "name": "sprint-panel",
  "displayName": "Sprint panel",
  "version": "0.1.0",
  "description": "Shows the days left in the sprint as a status item.",
  "apiVersion": "^1.0",
  "main": "lib/index.mjs",
  "permissions": [
    { "kind": "files", "paths": ["data"], "write": true },
    { "kind": "network", "hosts": ["api.example.com"] },
    { "kind": "commands", "programs": ["git"] }
  ],
  "contributes": {
    "commands": [{ "id": "sprint.refresh", "title": "Refresh the sprint" }],
    "statusItems": [{ "id": "sprint.days", "title": "Days left" }],
    "taskHooks": [{ "event": "done" }],
    "languages": [{ "code": "pl", "file": "i18n/pl.json" }]
  }
}
```

| Field         | Rule                                                                                                      |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `name`        | 2 to 50 lowercase letters, digits or dashes, starting with a letter; the same as the folder.              |
| `apiVersion`  | The API versions the plugin was built for: `^1.0`, `~1.0`, `>=1.0`, `1.0` or an exact version. Now 1.0.0. |
| `main`        | A `.js` or `.mjs` file inside the plugin; an ES module whose default export has `activate`.               |
| `permissions` | `files` (paths inside the plugin, read only unless `write`), `network` (https host names), `commands`.    |
| `contributes` | At least one of the nine kinds below. An unknown kind or a duplicate id is refused.                       |

| Kind               | Declared as                              | The entry answers with                                       |
| ------------------ | ---------------------------------------- | ------------------------------------------------------------ |
| `commands`         | `{ id, title }`                          | `commands[id]()`                                             |
| `statusItems`      | `{ id, title }`                          | `statusItems[id]()` returning the text                       |
| `taskHooks`        | `{ event }`: started, stageChanged, done | `taskHooks[event](task)`                                     |
| `trackerHooks`     | `{ event }`: taskChanged, commentAdded   | `trackerHooks[event](item)`                                  |
| `pipelineSteps`    | `{ id, title }`                          | `pipelineSteps[id]({ project })` returning `{ ok, summary }` |
| `auditRules`       | `{ id, title, severity }`                | `auditRules[id]({ project, files })` returning findings      |
| `views`            | `{ id, title }`                          | nothing: the page `views/<id>.html`                          |
| `settingsSections` | `{ id, title }`                          | nothing: the page `settings/<id>.html`                       |
| `languages`        | `{ code, file }`                         | nothing: a flat JSON object of texts for `context.t`         |

A handler the entry returns but the manifest does not declare is ignored and named in the plugin's log.

## The entry

```js
export default {
  activate(context) {
    return {
      statusItems: {
        'sprint.days': async () => {
          const sprint = JSON.parse(await context.files.read('data/sprint.json'))
          return context.t('sprint.days', { days: sprint.days })
        }
      }
    }
  }
}
```

The types are in the package `@skribly/agent-plugin` (generated in `packages/agent-plugin`). The entry is loaded
straight from the folder, so it cannot import packages: it bundles what it needs or uses none.

`context` has `files.read` and `files.write` (paths relative to the plugin), `net.fetch` (https only, declared hosts,
no redirect followed, the answer cut at 1 MB), `programs.run` (a declared program name, an argument list, no shell,
at most 60 s), `t` and `log`. A call outside what is declared and granted fails with the reason, and the refusal is in
the plugin's log.

## The sandbox

The entry runs in a hidden window with Chromium's sandbox: no Node, no `require`, no `process`. Every request of the
window is cancelled except the plugin's own files, so `fetch` and `XMLHttpRequest` fail; `window.open` and navigation
are refused; every permission (camera, notifications and the rest) is refused. WebRTC is removed from the page
(`RTCPeerConnection` and its kin are `undefined` and cannot be defined again), the window sends no UDP outside a proxy
and its proxy leads nowhere, so no peer connection can reach a host either; WebSocket, EventSource and service workers
fail too. The only way out is `context`.

Pages of views and settings sections are shown over the page area of the main window, in the plugin's own locked
session with the same rules: no request but the plugin's own files, no WebRTC, no window, no dialog and no navigation
except to another page of the same plugin. **Go to the plugin page** moves the keyboard into the page and Escape
brings it back. In API 1.0
they are static: their own scripts and styles, no requests.

What the plugin may write (`files` with `write`) is its data: it is never served as a page or a script, it does not
count as a change of the plugin, and the manifest, the entry, the pages and the language files may not lie in it. Paths
are compared the way macOS and Windows open them: `Data/`, `DATA/`, another Unicode form of the name or (on Windows)
`data./` are the same folder as `data/`. Name the entry, the pages and the language files exactly as they are on disk.

## Enable, change, disable, remove

- A plugin found in the folder is off. Enabling it records which of its declared permissions you grant.
- Any change of the plugin's files (a rebuild, a pull, an edit), except its data, turns it off and marks it changed
  until you review and enable it again.
- Disabling stops it and keeps the grants for the next review; removing moves the folder and its history to the
  system trash.
- Enabling enables what the review showed. If the plugin's files change between the review and the press of
  **Enable**, the enable is refused, the change is kept in the history, the files go back to the last enabled version
  and the page asks you to review again. Files named by a `.gitignore` of the plugin are part of the review too.
- Every enable is a commit of the plugin's history, which the app keeps in `plugin-repos/<name>.git` of its data
  folder. The review shows the change since the last enable and can restore any earlier commit as a new one (the
  plugin is then off until you enable it again).
- Do not put a `.git` folder or file in a plugin: such a plugin is refused, because git would read its settings
  outside the sandbox. Keep the plugin's source in a repository of its own and copy the built folder in, or let the
  app keep the history.

## The review page

**Extend the agent** is the last item of the activity bar and is also reached from Settings → Extensions. It lists the
plugins of the extensions folder with their state (off, enabled, running, changed since enabled, has errors). For one
plugin it shows what needs fixing, what it adds, each declared permission in plain words with a box to tick, the
change since the last enable (or all its files before the first one), the history with **Restore** on every commit
and the plugin's log. **Enable with the selected ones** grants only what is ticked; an enabled plugin offers its
commands, status items and pages under **Use the plugin**. **Run the plugin's tests** asks first, because the tests
are the plugin's code running outside the sandbox.

- A plugin starts on its first use and stops when it is disabled, removed or changed and when the app quits. At most
  eight run at once. Starting has 15 s and each call 30 s.
- A request of a plugin is a network call of the app: the switch "no network calls by the app" (Settings → Privacy
  and network) stops it, and the privacy sheet lists it as "Plugins from extensions".
