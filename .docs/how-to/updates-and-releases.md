# Updates and releases

Skribly is open source: its code and its installers live in the same public repository,
[`skribly/agent`](https://github.com/skribly/agent), and the app updates itself from that repository's
[GitHub Releases](https://github.com/skribly/agent/releases). It checks at startup and every 4 hours, downloads the
new version in the background and installs it on the next restart. A release is built only from a tag `v<version>`
on `main`, where `<version>` is the version in `package.json`; nothing else starts one.

← [Documentation index](../README.md)

## How auto-update works

Every system reads the GitHub Releases of `skribly/agent` with no token (`src/shared/update-feed.ts`). Windows and
Linux use `electron-updater` with a fixed `github` feed (`skribly/agent`); macOS uses Skribly's own updater
(`src/main/services/mac-updater.ts`), because the app is not signed and the standard one would refuse it. Its own
updater checks the SHA-512 of the download before it replaces the app.

Two channels, chosen with **Settings → Updates → Test releases (beta)** (off by default) and read before every check:

| Channel | Windows and Linux                                               | macOS                                                                            |
| ------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| stable  | the latest full release (`allowPrerelease` off)                 | `releases/latest/download/latest-mac.yml`                                        |
| beta    | the newest release, prereleases included (`allowPrerelease` on) | the newest tag of `releases.atom`, then `releases/download/<tag>/latest-mac.yml` |

Every release, a prerelease too, carries `latest.yml`, `latest-mac.yml` and `latest-linux.yml`, because
`electron-builder.yml` sets `detectUpdateChannel: false`. Turning beta off again keeps the installed prerelease until
a newer full release comes out; `1.1.0-beta.2` is older than `1.1.0`.

| When                  | What happens                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 8 s after startup     | first check (only in a built app and with **Update automatically** enabled)                                                                      |
| every 4 hours         | another check                                                                                                                                    |
| back in the app       | another check when the last one is older than half an hour                                                                                       |
| new version available | background download; status bar: "Downloading <version> N%"                                                                                      |
| downloaded            | status bar: "Version <version> ready — restart"; clicking it installs and restarts. Without a click, the update is installed when the app quits. |
| the download fails    | status bar: **New version available**, which opens the page of the release; **Settings → Updates** gives the reason                              |
| the check fails       | status bar: **Updates not checked**, which opens **Settings → Updates** with the reason                                                          |

**Settings → Updates** shows the version, OS and architecture, a **Check for updates** button, download progress, the
**Update automatically** toggle (check at startup and every 4 hours), the **Test releases (beta)** toggle and the data
directory. **Settings → About and authors** names the channel. In a development build
(`npm run dev`) the check returns "Development version — updates work in the built app".

A window that opens later, for example from the tray, shows the same state. Versions up to 1.3.1 forgot it with the
window and said nothing in the status bar when a check failed.

The **portable build of Windows** (`Skribly-Portable-<version>-x64.exe`, also what Scoop installs) never downloads or
runs an installer, because the feed holds only the NSIS one and that would put a second copy on the computer. It checks
at the same times, and **New version available** in the status bar leads to the next step: for a copy that Scoop keeps,
**Settings → Updates** with the command `scoop update skribly-agent` (close the app first, Scoop does not replace a
running one); for any other copy, and for a test release, which Scoop does not have, the page of the release with the new
file. The app knows the portable build by the variable `PORTABLE_EXECUTABLE_FILE`, which its launcher sets. Older
versions do not check it: with them, turn **Update automatically** off, or update with Scoop before a new version arrives.

When **Settings → Privacy and network → No network calls by the app** is on, no check is made and the page says that the
network is switched off. See the [Privacy sheet](../reference/privacy.md).

Versions up to 1.0.37 read a private feed and had a **GitHub token** field in **Settings → Updates**. The field is gone;
a token saved there is deleted from the app's secret store at the next start. A 1.0.x install does not find the new
releases by itself: install the latest release once by hand, and later versions arrive by themselves
([Release home](release-home.md#older-installs)).

Updates by package:

| System  | What the updater downloads                                                                                                                            |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS   | the `-mac.zip` of its architecture (that's why a release holds both `.dmg` and `.zip`); it checks the SHA-512 first                                   |
| Windows | the NSIS installer `latest.yml` names (`Skribly-Setup-<version>.exe`); the portable version doesn't update itself, it only says that a new one is out |
| Linux   | the AppImage, or the `.deb` or `.rpm` it was installed from; a package update asks for the administrator password once                                |

Every path is tested against a local feed with two prereleases (`test/updater/local-feed.test.ts`); the result
and the table of the real update are in [Update test of 1.1](../reference/update-test-2026-11.md).

What an install, an update and an uninstall leave on each system is in
[Install footprint](../reference/install-footprint.md).

## Upgrading from the previous name

The app used to be called Skryba Agent Workflow. Updating to Skribly Agent keeps everything, on every system:

| What            | What happens after the update                                                                                                                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data directory  | An install that already has `Skryba Agent Workflow` in the user data folder stays on it, so settings, tokens, sessions and sign-ins are kept. It also starts under the old name, because that name selects the system keychain entry that encrypts tokens and cookies. New installs use `Skribly Agent`. |
| Project folders | New work goes to `.skribly/`. Tasks already in `.skryba/` stay there and are still listed and resumed, because agents and worktree links know that path.                                                                                                                                                 |
| Home folder     | `~/.skribly/control.json` is the new location; it is also written to `~/.skryba/` when that folder exists. Worktrees in `~/.skryba/worktrees` stay valid; new ones are created in `~/.skribly/worktrees`.                                                                                                |
| Command and MCP | `skryba` keeps working next to `skribly`, in panes and as an installed command. MCP tools are now `skribly_*`; calls to `skryba_*` still work.                                                                                                                                                           |
| Environment     | `SKRIBLY_*` variables come first and `SKRYBA_*` still work as a fallback (`DATA_DIR`, `CONTROL`, `TERMINAL`, `DEMO_LANG`). Agent sessions get both `SKRIBLY_TRACKER_URL`/`SKRIBLY_TRACKER_TOKEN` and the `SKRYBA_TRACKER_*` pair.                                                                        |
| Saved choices   | Themes, tracker accounts of kind `skryba`, the `skryba://` link scheme, commit hooks and interface preferences carry over.                                                                                                                                                                               |

On macOS an updated app keeps its existing location, `/Applications/Skryba Agent Workflow.app`; only a fresh install from the
`.dmg` uses the new name. If you install that way, remove the old bundle; the data directory stays in use either way.

## Versioning

The version is the `version` field of `package.json`, set by the release commit; the CI run number no longer makes
versions. The tag is `v` plus that version and sits on `main`. The first release from a tag is `v1.1.0` (the last
release numbered by CI was 1.0.37). A version with `-beta.<n>` (`1.1.0-beta.0`) and its tag make a prerelease.

A release, step by step (the owner's; Actions run only for the tag):

1. On `develop`: `npm version 1.1.0 --no-git-tag-version`, move the `Unreleased` part of `CHANGELOG.md` under
   `## [1.1.0] - <date>`, write the short notes in English and Polish into `.docs/release-notes/1.1.0.md` (optional; they
   open the release page), commit `chore(release): 1.1.0`.
2. Merge `develop` into `main` and push `main`.
3. Tag the merge on `main` and push the tag: `git tag v1.1.0 origin/main && git push origin v1.1.0`.
4. The `Release` workflow builds and publishes; `gh release view v1.1.0 -R skribly/agent` shows the files.

For a prerelease, step 1 sets `1.1.0-beta.0` (the notes then come from `## [1.1.0-beta.0]`, else `## [1.1.0]`, else
`## [Unreleased]`) and the tag is `v1.1.0-beta.0`. A full release needs its own section, or the publish job stops.

A tag that differs from `v` plus the `package.json` version, or a commit that is not on `main`, stops the run in its
first job. A re-run of a failed run picks up a draft it left; a published release is never overwritten.

## CI and releases

The workflows live in `.github/workflows/`:

| Workflow           | When                                                                   | What it does                                                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`           | pull request, push to `develop`; the release gate                      | `npm ci`, `npm run check` (types, lint, format, tests, build, headers, licences), gitleaks; on a pull request also the end-to-end specs on macOS, Windows and Linux (xvfb) |
| `branch-flow.yml`  | push to `main`                                                         | fails when a commit new on `main` is neither a merge nor in `develop`                                                                                                      |
| `release.yml`      | push of a tag `v*`; by hand with a tag (`workflow_dispatch`)           | the release below                                                                                                                                                          |
| `winget-test.yml`  | pull request that changes `scripts/winget.mjs`; by hand with a version | writes, validates and installs the winget manifests of a release ([below](#submitting-to-winget))                                                                          |
| `install-test.yml` | pull request that changes `scripts/install/`; by hand                  | runs the one-line installers on macOS, Linux and Windows (above)                                                                                                           |

```mermaid
flowchart LR
  T[tag v1.1.0 on main] --> G[Tag check]
  G --> V[Gate: ci.yml]
  V --> M[macOS arm64 + x64]
  V --> W[Windows x64 + arm64]
  V --> L[Linux x64]
  M & W & L --> P[fixed names + SHA256SUMS.txt + notes, publish to the Releases of skribly/agent]
```

1. **Tag check** (`node scripts/release.mjs guard <tag>`): the tag is `v<major>.<minor>.<patch>` or
   `v<major>.<minor>.<patch>-beta.<n>`, equals `v` plus the `package.json` version and its commit is on `main`;
   `node scripts/release.mjs kind <tag>` says whether it is a release or a prerelease.
2. **Gate**: `ci.yml`.
3. **Build** on three GitHub-hosted runners (free for a public repository) with read-only permissions: `npm ci`, a `node-pty` binary for the second architecture
   (mac x64 on an arm64 runner, Windows arm64 on x64), `npm run build`, `electron-builder --publish never` without
   signing; its `afterPack` hook `build/fuses.mjs` sets the Electron fuses (`.docs/reference/electron-checklist.md`
   item 19). Then `node scripts/release-smoke.mjs` runs the packaged app: `--self-test-secrets` and the
   `skribly mcp` `tools/list` through a shim of the form `<app> --skribly-cli`; on Linux under `xvfb-run`
   with an unlocked gnome-keyring. Any error fails the job. The installers, `.zip`, `.blockmap` and `latest*.yml` go up
   as a workflow artifact.
4. **Publish**: `node scripts/release.mjs files <version> dist` fails when any installer, zip or feed is missing,
   copies each installer to its fixed name and writes `SHA256SUMS.txt` over every file. The notes are the
   short text of `.docs/release-notes/<version>.md` when there is one and the `CHANGELOG.md` section of the version
   (`node scripts/release-notes.mjs <version>`) and end with the install notes
   for an unsigned app. With the `GITHUB_TOKEN` of the run (`contents: write`, this job only) it creates a draft in
   the same repository, uploads every file, checks that the draft holds exactly those files and only then publishes
   it: as the latest release, or for a `-beta` tag as a prerelease that is not marked latest.

Installed apps see a release only once it is published, with the files of all three systems.

## Download names

Each installer is published twice: under its versioned name, which `latest*.yml` points at, and under a fixed name, so
`https://github.com/skribly/agent/releases/latest/download/<fixed name>` always gives the newest full release. The
download page of the site links these fixed names. The table lives in `scripts/release.mjs`; the release workflow and
`test/release.test.ts` read it, and the test fails when this table differs (`node scripts/release.mjs table` prints it).

| System  | File                                              | Fixed name                      | Versioned name                       |
| ------- | ------------------------------------------------- | ------------------------------- | ------------------------------------ |
| macOS   | disk image, Apple Silicon, arm64                  | `Skribly-mac-arm64.dmg`         | `Skribly-{version}-arm64.dmg`        |
| macOS   | disk image, Intel, x64                            | `Skribly-mac-x64.dmg`           | `Skribly-{version}-x64.dmg`          |
| Windows | installer, x64 and arm64 in one file              | `Skribly-Setup.exe`             | `Skribly-Setup-{version}.exe`        |
| Windows | installer, x64                                    | `Skribly-Setup-x64.exe`         | `Skribly-Setup-{version}-x64.exe`    |
| Windows | installer, arm64                                  | `Skribly-Setup-arm64.exe`       | `Skribly-Setup-{version}-arm64.exe`  |
| Windows | portable, x64, no install and no automatic update | `Skribly-Portable-x64.exe`      | `Skribly-Portable-{version}-x64.exe` |
| Linux   | AppImage, x86_64                                  | `Skribly-linux-x86_64.AppImage` | `Skribly-{version}-x86_64.AppImage`  |
| Linux   | Debian and Ubuntu package, amd64                  | `Skribly-linux-amd64.deb`       | `Skribly-{version}-amd64.deb`        |
| Linux   | Fedora and openSUSE package, x86_64               | `Skribly-linux-x86_64.rpm`      | `Skribly-{version}-x86_64.rpm`       |

A release also holds `Skribly-<version>-arm64-mac.zip` and `Skribly-<version>-x64-mac.zip` (macOS updates), the
`.blockmap` files (smaller downloads for updates), `latest.yml`, `latest-mac.yml` and `latest-linux.yml` (the update
feeds) and `SHA256SUMS.txt`.

## Unsigned installers

Skribly is not signed with a paid certificate (signing certificates cost money and the project takes none), and the
release notes say so on every release. The macOS app carries an ad-hoc signature, and its own updater checks the
SHA-512 of every update. The one-line installers, Homebrew and Scoop install without any first-run warning, because
a download made by a command line tool carries no quarantine flag or Mark of the Web; the reasons, the proof and the
free signing route for Windows (SignPath Foundation, prepared in the `sign` job) are in [Code signing](code-signing.md).
For a browser download:

- **macOS (Gatekeeper):** when macOS blocks the first start, open System Settings → Privacy & Security, scroll to
  Security and click **Open Anyway** next to Skribly Agent, then confirm with your password. Or run
  `xattr -dr com.apple.quarantine "/Applications/Skribly Agent.app"`.
- **Windows (SmartScreen):** in "Windows protected your PC" click **More info**, then **Run anyway**.
- **Linux:** `chmod +x` the AppImage before the first start.
- **Checksums:** in the folder with the download, macOS `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`, Linux
  `sha256sum -c SHA256SUMS.txt --ignore-missing`, Windows PowerShell `Get-FileHash .\Skribly-Setup.exe -Algorithm SHA256`
  compared with that file's line in `SHA256SUMS.txt`.

## One-line installers and package managers

All of them read the fixed names above, so a release needs no change to them:

| Route                                                    | Where it lives                                                                                                   | How it follows a release                                                                                                                  |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `curl -fsSL https://agent.skribly.pl/install.sh \| bash` | `scripts/install/install.sh`, published by the site (`npm run installers -w agent` in `skribly/sites` copies it) | downloads `releases/latest/download/<fixed name>` and checks it against `SHA256SUMS.txt`                                                  |
| `irm https://agent.skribly.pl/install.ps1 \| iex`        | `scripts/install/install.ps1`, published the same way                                                            | the same; runs the NSIS installer with `/S /currentuser`                                                                                  |
| `brew install --cask skribly/tap/skribly-agent`          | [skribly/homebrew-tap](https://github.com/skribly/homebrew-tap)                                                  | its `bump.yml` checks every 6 hours (or `gh workflow run bump.yml -R skribly/homebrew-tap`), commits the new version and test-installs it |
| `scoop install skribly/skribly-agent`                    | [skribly/scoop-bucket](https://github.com/skribly/scoop-bucket)                                                  | the same, with `gh workflow run bump.yml -R skribly/scoop-bucket`                                                                         |
| `winget install Skribly.Agent`                           | `scripts/winget.mjs`, not submitted yet ([Code signing](code-signing.md#every-route-and-what-it-costs))          | a new manifest per version in `microsoft/winget-pkgs`                                                                                     |

`.github/workflows/install-test.yml` runs both scripts for real on macOS, Ubuntu (deb with sudo, AppImage without),
Fedora (rpm) and Windows (PowerShell 5.1 and 7) on every pull request that changes them, and by hand with
`source=live` against the published copies on agent.skribly.pl.

### Submitting to winget

`node scripts/winget.mjs <version> <folder>` writes the manifests of a release (schema 1.28.0): the x64 and arm64 NSIS
installers, each for the user (`/currentuser`) and the machine (`/allusers`), with the SHA-256 of `SHA256SUMS.txt`.
`.github/workflows/winget-test.yml` validates them and installs and uninstalls the app for the user with them on
Windows, on a pull request that changes the script and by hand for any version
(`gh workflow run winget-test.yml -R skribly/agent -f version=<version>`); its artifact `winget-manifests` holds the
files. winget marks an installer of its reviewed source as trusted, but one of a local manifest as a file from the
internet, which makes SmartScreen ask. The workflow therefore puts `github.com` into the trusted zone of its throwaway
runner, so the installer carries the same mark as it will from the reviewed source.

Nothing is submitted yet. It is the owner's call: the pull request in `microsoft/winget-pkgs` is public, goes out under
the owner's GitHub account and asks once for Microsoft's contributor licence agreement. To submit, copy the `manifests`
folder of the artifact into a fork of `microsoft/winget-pkgs` and open a pull request with that one version:

> **New package: Skribly.Agent version &lt;version&gt;**
>
> Skribly Agent is an open-source (MIT) desktop IDE that runs coding agents such as Claude Code, Codex and Gemini CLI
> side by side. Source: https://github.com/skribly/agent. The installers are electron-builder NSIS installers built
> by the repository's public release workflow; they are not code-signed. `winget validate` passes and the package
> installs and uninstalls with `winget install --manifest` for the user scope.

Each later version is one more such pull request.

## Why the configuration looks the way it does

The workflow and `electron-builder.yml` carry no comments; the reasons live here.

- **One public repository.** The source and the installers live in `skribly/agent`, so anyone can read the code that
  built a release, download it and the app reads its updates with no token. What a release holds and the owner's
  one-time setup are in [Release home](release-home.md).
- **No secret to publish.** The publish job writes with the run's own `GITHUB_TOKEN`; it is the only job with
  `contents: write`, every other job reads only, and the workflow starts with `permissions: {}`. The build jobs
  publish nothing (`--publish never`); their files reach the publish job as a workflow artifact. The workflow uses no
  cache, so a cache written elsewhere cannot reach a release build. The one secret it may name,
  `SIGNPATH_API_TOKEN`, belongs to the `sign` job (`contents: read`, `actions: read` so SignPath can fetch the
  artifact), which runs only when the variable `SIGNPATH_ORGANIZATION_ID` is set ([Code signing](code-signing.md)).
  Without it the job is skipped and the publish job takes the unsigned files as before.
- **Pinned actions.** Every action is pinned by its commit SHA, the same SHA in every workflow.
- **`detectUpdateChannel: false`.** electron-builder would name the feeds of a `-beta` version `beta*.yml`; with this
  switch every release carries `latest*.yml`, which both updaters read.
- **A draft first.** The release is created as a draft, filled and checked, then published in one step, so an
  installed app never sees half a release.
- **One macOS job for both architectures.** arm64 and x64 go through one job because both feed one `latest-mac.yml`;
  separate jobs would overwrite each other's file.
- **`node-pty` per platform.** `@lydell/node-pty` ships a prebuilt binary as a separate package for each platform and
  `npm` installs only the one of the building machine. The second architecture (mac x64 on an arm64 runner, Windows
  arm64 on x64) gets its package in a separate step; the `index.js` of `node-pty` picks the right one at run time from
  `process.arch`.
- **`rpmbuild`.** The `.rpm` package is built with `rpmbuild`, which the Ubuntu runner does not have by default, so the
  Linux job installs it, with `xvfb` and `gnome-keyring` for the smoke test.
- **Fixed names are copies.** The fixed names are copies made by the publish job; the versioned files stay untouched,
  because `latest*.yml` points at them.
- **Native terminals.** `pty.node` and `spawn-helper` must lie outside `app.asar` (`node-pty` rewrites the path to
  `app.asar.unpacked` itself). The binaries are prebuilt (N-API, one package per platform), so nothing is rebuilt.
- **Old link scheme.** The former `skryba://` scheme stays registered, so links made before the rename still open the
  app.
- **Zip for macOS.** The zip name has no spaces; the zip is needed for automatic updates because `latest-mac.yml`
  points at it.
- **Three NSIS installers.** The NSIS name carries `${arch}` and two architectures are built, so electron-builder makes
  one installer with both (`Skribly-Setup-<version>.exe`, the one `latest.yml` names) and one per architecture. The
  portable version does not update itself, because `electron-updater` handles only NSIS.
- **Fixed NSIS GUID.** The GUID is derived from the former `appId` (`pl.dawidolko.skryba.agentworkflow`). The
  installer recognises the previous version by it; without the fixed GUID an update would install a second copy next to
  the old one. Do not change it.
- **NSIS uninstall hook.** `build/installer.nsh` removes the `skribly` command and the `skribly://` and `skryba://`
  handlers on a real uninstall, not on the silent uninstall an update runs.
- **Own after-remove script for deb and rpm.** rpm runs the old package's `%postun` after the new package's `%post`;
  electron-builder's default script then removed the `/usr/bin/skribly-agent` link the update had just made.
  `build/linux/after-remove.sh` does nothing on an upgrade.
- **Linux package name.** The package name follows `package.json`, so an update replaces the former package instead of
  standing beside it.

## Building on your machine

```bash
npm ci
npm run dist          # current OS
npm run dist:mac      # or :win, :linux
```

The files appear in `release/` (git-ignored). A local build never publishes; only the release workflow does.
`node scripts/release-smoke.mjs` runs the same smoke test as the workflow against the unpacked app in `release/`.
