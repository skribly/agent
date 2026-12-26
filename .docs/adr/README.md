# Architecture decision records

Decisions for the whole Skribly ecosystem are kept with the shared Skribly tooling, which is not public, with the rules for writing one. A decision that concerns only this repository is recorded here, in the same format, numbered from 0001.

## Index

- [0001](0001-cli-without-run-as-node.md) Run the `skribly` command through a headless mode of the app, not as Node (accepted, 2026-11-11).
- [0002](0002-plugin-api.md) Extend the Agent through declared plugins, never through patches (accepted, 2026-11-20).
- [0003](0003-plugin-code-in-a-sandboxed-renderer.md) Run plugin code in a sandboxed hidden renderer, not in a Node utility process (accepted, 2026-12-04; amends where plugin code runs in 0002).
- [0004](0004-managed-policy.md) Cap agent permissions with local policy files, never from the network (proposed, 2026-11-28).
- [0005](0005-extension-runtime-and-review.md) Run, build, review and limit plugins of the extension API (accepted, 2026-12-04; accepts 0003, amends 0002 with the page convention and the data paths).
- [0006](0006-window-capture-text.md) Capture a window with its on-screen text: use the system's text recognition, and add no OCR dependency for now (accepted, 2026-12-09).
- [0007](0007-agent-state-hooks-and-local-endpoint.md) Local hook endpoint and non-destructive hook installation for agent state reporting (proposed, 2026-12-11).
- [0008](0008-acp-client-protocol-v1.md) Zero-dependency Agent Client Protocol (ACP) v1 stdio client (proposed, 2026-12-11).
- [0009](0009-tracker-messages-wait-for-a-click.md) A message from the issue page always waits for a click (proposed, 2026-12-26).
