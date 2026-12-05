---
status: accepted
date: 2026-12-04
decision-makers: the maintainers; proposed on 2026-11-26 with the plugin host (agent#64), accepted on 2026-12-04 under the owner's delegation of 2026-12-03 with ADR 0005, which carries it out
---

# Run plugin code in a sandboxed hidden renderer, not in a Node utility process

## Context and Problem Statement

ADR 0002 says plugin code "runs in its own process (an Electron utility process)" and that "a plugin request outside its permissions is refused and logged". The broker of agent#64 refuses every context call the manifest does not declare or the person did not grant, but a plugin does not have to use the context: code in a utility process is a full Node.js program. On Electron 45.3.0 (the app's version) a utility process started with `execArgv: ['--permission', '--allow-fs-read=<plugin folder>/*']` still has `process.permission` undefined, reads files outside the folder, starts child processes and reaches the internet (checked on Linux on 2026-11-26 with a throwaway main and child script). Node's permission model therefore does not confine a utility process, and the promise of ADR 0002 cannot be kept there. Where does plugin code run so that the declared permissions are the only way out?

## Considered Options

- A hidden `BrowserWindow` per plugin with `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, its own in-memory session whose every web request is cancelled, a strict Content Security Policy (`default-src 'none'; script-src 'self'`) and a `MessagePort` to the broker as the only channel.
- An Electron utility process, as ADR 0002 says, accepting that plugin code has full Node access and relying on review.
- An Electron utility process with Node's `vm` module around the plugin. `vm` is not a security boundary (Node's own documentation says so).
- A WebAssembly or QuickJS interpreter in the main process (a new dependency, a second JavaScript engine to keep current).

## Decision Outcome

Chosen option: "a hidden sandboxed renderer per plugin", because Chromium's renderer sandbox is the confinement the app already relies on for its own windows, it needs no new dependency, and with requests cancelled in its session and no Node, the `MessagePort` to the broker is the plugin's only way to touch files, the network or programs.

- The host of agent#64 (`src/plugin-host/host.ts`) keeps its protocol. It runs as the page script of a hidden window loaded from a `skribly-plugin://<name>/` scheme that serves only the plugin's own folder. It loads the entry with a dynamic `import()` from that scheme, so the entry must be an ES module without Node imports.
- The window's session: `webRequest.onBeforeRequest` cancels everything except the plugin scheme, permission requests (camera, notifications, and the rest) are denied, downloads are cancelled, `window.open` and navigation are refused, and devtools are off in packaged builds.
- Network requests of a plugin go only through the broker's `http` call, which runs in the main process behind `guard()` and a new privacy-sheet entry `plugins`.
- Views and settings sections render in a sandboxed `<iframe>` of the same scheme inside the app's window, with the same policy, as ADR 0002 already says.
- Cost: a renderer per plugin uses more memory than a utility process. The loader may later share one hidden window between the plugins of one person, each in its own iframe and its own port.

### Consequences

- Good, because what a plugin declares and is granted is then the whole of what it can do, which is the point of ADR 0002.
- Good, because no new dependency is needed and the sandbox is Chromium's, kept current with Electron.
- Bad, because plugin entries cannot use Node modules; a plugin that needs a program uses the broker's `programs.run` with a declared program.
- Bad, because each plugin costs a renderer process until plugins share one.

### Confirmation

An e2e test loads a sample plugin whose entry tries `fetch` to an outside host, `import('node:fs')` and opening a window, and asserts that all three fail, while the same plugin's declared broker calls work. The unit tests of agent#64 keep checking the broker.

## More Information

This record amends ADR 0002 in one point, where plugin code runs. Everything else in ADR 0002 stays. It was accepted on 2026-12-04 together with ADR 0005, which starts the host in the app (`src/main/plugin-host/runtime.ts`) and whose end-to-end check is the confirmation above.
