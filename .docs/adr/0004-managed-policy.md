---
status: proposed
date: 2026-11-28
decision-makers: implemented as a reasonable default by the working agent; the owner may revisit
---

# Cap agent permissions with local policy files, never from the network

## Context and Problem Statement

The agent guard and the four permission modes of a session are chosen per project and can be changed at any time in Settings or the chat. A person, a machine image or a team may want a ceiling that no session on that machine or in that repository can go above (for example no full access, the guard always on). How is that ceiling stored, who can change it, and what happens when more than one file applies?

## Considered Options

- A policy file on the machine and an optional file in the repository, merged with the strictest cap of each field winning, never fetched from the network.
- A remote policy server or signed team document the app pulls on start.
- Only Settings, with no file a team can commit.
- A single environment variable that locks one switch.

## Decision Outcome

Chosen option: "Local policy files, strictest cap wins", because it stays offline, can be committed with a project, and cannot be loosened from Settings.

- The machine file is `<dataDir>/policy.json`, written from Settings → Command guard. An optional `~/.skribly/policy.json` also applies to every project on the machine, so a managed install can drop a file without opening the app.
- The team file is `.skribly/policy.json` in the project folder or a parent, up to the git root. The app never rewrites it; a change is a commit.
- Each file may set `maxPermissionMode`, `agentGuardRequired`, `networkOffRequired`, `denyAutoUpdate` and `allowedAgents`. Unknown keys are ignored. A missing or malformed file is ignored.
- When several files apply, the strictest cap of each field wins: the lowest permission mode, any required lock, the intersection of allowed agent lists. A team file cannot loosen a machine cap.
- The cap is applied when a chat starts and when a mode is chosen or cycled, and the matching controls in Settings are disabled. Stored settings are not rewritten, so they return if the policy file is removed.
- This record is proposed: the owner may drop the home path, add a signed team document, or choose a different merge rule later.
