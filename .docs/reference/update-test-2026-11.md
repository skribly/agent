# Update test of 1.1

Whether an installed Skribly Agent 1.1 updates itself on every system. The test has two parts: an automated test
against a local feed, which runs with every `npm test`, and the real update from one published prerelease to the
next, which needs the public repository and its first releases.

← [Documentation index](../README.md) · [Updates and releases](../how-to/updates-and-releases.md)

## Automated test against a local feed

`test/updater/local-feed.test.ts` starts a local HTTP server that lays out the GitHub Releases of `skribly/agent` the
way GitHub serves them (`releases.atom`, `releases/download/<tag>/latest*.yml` and the files) with two prereleases,
`v1.1.0-beta.1` (the installed version) and `v1.1.0-beta.2`. The app's updater (`src/main/services/updater.ts`) reads
it on the beta channel:

- **macOS** through the app's own updater: the newest tag of `releases.atom`, `latest-mac.yml`, the zip of the
  machine's architecture, the SHA-512 check, the unpacked app and the install script that replaces the bundle and
  relaunches it.
- **Windows (NSIS), Linux AppImage, deb and rpm** through the real `electron-updater` classes (`NsisUpdater`,
  `AppImageUpdater`, `DebUpdater`, `RpmUpdater`) with a plain Node HTTP executor. The feed the app sets is checked to
  be the public `skribly/agent` feed of `src/shared/update-feed.ts`, then pointed at the local host.

For each of the five paths the test checks three cases:

| Case                                | Expected                                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| a newer prerelease is published     | `checking` → `downloading` → `ready` ("restart to update"), the downloaded file equals the served one, install |
| the installed version is the newest | `none`, nothing downloaded                                                                                     |
| the file does not match its SHA-512 | `error` with the checksum message, nothing to install                                                          |

No request carries an `Authorization` header. Differential downloads are switched off in the test, because they depend
on the installed file, not on the feed.

| Date       | Command                                          | System                           | Result                    |
| ---------- | ------------------------------------------------ | -------------------------------- | ------------------------- |
| 2026-12-03 | `npx vitest run test/updater/local-feed.test.ts` | macOS 26 (arm64), Node 26        | pass, 15 of 15, about 1 s |
| 2026-12-04 | `npx vitest run test/updater/local-feed.test.ts` | macOS 26.6 (arm64), Node 26.13.0 | pass, 15 of 15            |

The test found one fault, fixed in the same change: when a download failed (for example on a checksum mismatch),
Windows and Linux showed the error, but the promise of the download was left rejected without a handler in the main
process. `updater.ts` now catches it.

## Real update from one prerelease to the next

Possible only after the repository is public: publish `v1.1.0-beta.1`, install it, publish
`v1.1.0-beta.2` and watch the installed app update itself with **Settings → Updates → Test releases (beta)** on.

| System                  | Package  | From → to             | Minutes | Result  |
| ----------------------- | -------- | --------------------- | ------- | ------- |
| macOS (owner's machine) | dmg, zip | 1.1.0-beta.1 → beta.2 | -       | not run |
| Windows                 | NSIS     | 1.1.0-beta.1 → beta.2 | -       | not run |
| Linux                   | AppImage | 1.1.0-beta.1 → beta.2 | -       | not run |
| Linux                   | deb      | 1.1.0-beta.1 → beta.2 | -       | not run |
| Linux                   | rpm      | 1.1.0-beta.1 → beta.2 | -       | not run |

A deb or rpm install updates itself too: `electron-updater` downloads the package and installs it on quit with the
administrator password (`pkexec`), as [Updates and releases](../how-to/updates-and-releases.md) says.
