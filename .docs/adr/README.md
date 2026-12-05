# Architecture decision records

Decisions for the whole Skribly ecosystem live in the `.docs/adr/` folder of `skribly/core`, with the rules for writing one. A decision that concerns only this repository is recorded here, in the same format, numbered from 0001.

## Index

- [0001](0001-cli-without-run-as-node.md) Run the `skribly` command through a headless mode of the app, not as Node (accepted, 2026-11-11).
- [0002](0002-plugin-api.md) Extend the Agent through declared plugins, never through patches (accepted, 2026-11-20).
- [0003](0003-plugin-code-in-a-sandboxed-renderer.md) Run plugin code in a sandboxed hidden renderer, not in a Node utility process (proposed, 2026-11-26; amends where plugin code runs in 0002).
- [0004](0004-managed-policy.md) Cap agent permissions with local policy files, never from the network (proposed, 2026-11-28).
