---
name: extend-skribly-agent
description: How Skribly Agent works and how to extend it or change its source. Use when asked to add something to Skribly Agent (a prompt, rule, skill, MCP server, command, agent, tracker, audit rule, theme, language, setting, view or API method), or to work in its repository.
license: MIT
metadata:
  version: 1.1.0-beta.1
---

# Extend Skribly Agent 1.1.0-beta.1

Skribly Agent is an Electron desktop app with a React renderer that runs coding agents side by side and joins them to
trackers, git, skills, audits and MCP. This pack describes the version above and is generated from its repository.

## How to work

1. Read `references/extension-points.md` and pick the smallest point that fits the wish. Prefer one that needs no
   code (an addition in the Extensions tab, a pipeline, a setting) over a change of the source.
2. Never patch the installed app. A change of the source is made in a clone of the repository, on a branch, and
   follows `references/rules.md`.
3. For a change of the source, read `references/code-map.md` and `references/architecture.md`, then follow the
   matching worked example in `references/examples.md`. Run `npm run check` before handing it over.
4. The `skribly mcp` server (`references/cli-and-mcp.md`) reads the state of the running app; its tools change
   nothing unless the person started it with `--allow-writes`, and each change is confirmed by the person.

## References

- `references/extension-points.md`: Every place the Agent is meant to be extended, with its code and guide.
- `references/code-map.md`: Every source file with the first sentence of its header.
- `references/examples.md`: Adding an API method, an agent, a tracker, an audit rule, a language and an addition.
- `references/rules.md`: Build, test, folder map, code rules, accessibility, safety and commits.
- `references/architecture.md`: Processes, the IPC contract, the service map and the data files.
- `references/cli-and-mcp.md`: The skribly command and every tool of skribly mcp.
- `references/settings.md`: Every setting with its default.
