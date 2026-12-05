# Install footprint

Every path the Skribly Agent installers and the app create on each system, what an update replaces, what an uninstall
removes and what stays on purpose (your data), with the commands that remove the rest. The installers are configured
in `electron-builder.yml`, `build/installer.nsh` (Windows) and `build/linux/after-remove.sh` (deb and rpm); the
folders the app itself reads and writes are listed with their reasons in the [Privacy sheet](privacy.md).

← [Documentation index](../README.md) · [Updates and releases](../how-to/updates-and-releases.md)

Names used below: the product name is `Skribly Agent`, the package name `skribly-agent`, the bundle id
`pl.dawidolko.skribly.agent`. An install that already had the former app keeps the former data folder name,
`Skryba Agent Workflow`, wherever `Skribly Agent` appears as a data folder below (see
[Upgrading from the previous name](../how-to/updates-and-releases.md#upgrading-from-the-previous-name)).

**Verified here** means checked on macOS for this page: by `npm run dist:mac` (2026-11-11), by
`test/installer-scripts.test.ts`, `test/updater.test.ts` and `test/release.test.ts`, or by reading the electron-builder
26.18 and electron-updater 6.8 templates in `node_modules`. **Not verified here** gives the command that verifies it on
that system.

## Every system

These come from the app, not from an installer, and are the same everywhere:

| Path                                                                          | Written when                                                                                                                                                 | On uninstall                             |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| the data folder (per system below)                                            | first start: settings, encrypted secrets, sessions, skills repository, themes, backups, the browser panel's profiles, `bin/` with the panes' `skribly` shims | stays (your data)                        |
| `~/.skribly/control.json`                                                     | every start: port and token of the local API, owner-only                                                                                                     | stays; harmless without the app          |
| `~/.skryba/control.json`                                                      | every start, only when `~/.skryba` already exists                                                                                                            | stays                                    |
| `~/.skribly/worktrees/` (or the folder in Settings)                           | when you create a worktree                                                                                                                                   | stays: it may hold your uncommitted work |
| `~/Downloads/Skribly Design/`                                                 | only when you download a file in the Claude tab                                                                                                              | stays (your files)                       |
| `.skribly/`, `.claude/skills`, `.agents/skills`, `.cursor/rules` in a project | only when you add tasks, extensions or skills there                                                                                                          | stays (part of the project)              |
| the agents' configuration (`~/.claude.json`, `~/.codex/config.toml` …)        | only after you confirm an MCP change                                                                                                                         | stays (it is the agents')                |

## macOS

Install: open the `.dmg` and drag Skribly Agent to Applications. The app is ad-hoc signed only (verified here:
`codesign -dv` prints `Signature=adhoc`), so Gatekeeper asks once after a browser download; see
[Getting started](../how-to/getting-started.md#the-first-start-of-a-direct-download). `install.sh` and the Homebrew
cask copy the same bundle to `/Applications` (or `~/Applications`) without the quarantine flag, so nothing is asked.

| Path                                                                                                                                                                             | Created by                               | Update                                                                        | Uninstall (drag the app to the Trash)      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------ |
| `/Applications/Skribly Agent.app`                                                                                                                                                | you, from the `.dmg`                     | replaced in place                                                             | removed by you                             |
| `skribly://`, `skryba://` handlers                                                                                                                                               | the app's `Info.plist` (verified here)   | follow the bundle                                                             | macOS forgets them once the bundle is gone |
| `~/Library/Application Support/Skribly Agent/`                                                                                                                                   | the app (data folder)                    | kept                                                                          | stays                                      |
| `~/Library/Preferences/pl.dawidolko.skribly.agent.plist`                                                                                                                         | macOS for the app                        | kept                                                                          | stays                                      |
| `~/Library/Caches/pl.dawidolko.skribly.agent/`, `~/Library/HTTPStorages/pl.dawidolko.skribly.agent/`, `~/Library/Saved Application State/pl.dawidolko.skribly.agent.savedState/` | macOS and Chromium, when they need them  | kept                                                                          | stay                                       |
| keychain item `Skribly Agent Safe Storage`                                                                                                                                       | the app, for its secrets                 | kept                                                                          | stays                                      |
| `~/.local/bin/skribly`                                                                                                                                                           | Settings → Install the `skribly` command | rewritten to the new app                                                      | stays, and fails until removed             |
| `$TMPDIR/skribly-update-…/`                                                                                                                                                      | the updater, while it downloads          | removed after the new app is in place (verified here: `test/updater.test.ts`) | —                                          |

**Update** (Skribly's own updater): it downloads the `-mac.zip` of its architecture into `$TMPDIR/skribly-update-…`,
checks its SHA-512, and when the app quits moves the old bundle aside, copies the new one to the same path, removes the
old one and then the download folder. If the copy fails, the old bundle is put back. One app stays installed. An app
installed under the former name keeps `/Applications/Skryba Agent Workflow.app`; installing from the `.dmg` instead
adds `Skribly Agent.app` beside it, so remove the old bundle then.

**Remove everything** after dragging the app to the Trash (your data included):

```bash
rm -rf ~/Library/Application\ Support/Skribly\ Agent ~/Library/Preferences/pl.dawidolko.skribly.agent.plist \
  ~/Library/Caches/pl.dawidolko.skribly.agent ~/Library/HTTPStorages/pl.dawidolko.skribly.agent \
  ~/Library/Saved\ Application\ State/pl.dawidolko.skribly.agent.savedState
rm -f ~/.local/bin/skribly ~/.local/bin/skryba
security delete-generic-password -s "Skribly Agent Safe Storage"
rm -rf ~/.skribly   # check ~/.skribly/worktrees for work you want to keep first
```

## Windows

Install: `Skribly-Setup.exe` (or the x64 or arm64 one). You choose the folder and whether to install for yourself or
for all users. The installer is not signed, so SmartScreen asks once.

| Path                                                                                                                                                   | Created by                                                              | Update                            | Uninstall (Settings → Apps → Skribly Agent → Uninstall)          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------- |
| `%LOCALAPPDATA%\Programs\Skribly Agent\` (for you) or `C:\Program Files\Skribly Agent\` (all users), or the folder an earlier version was installed in | the installer                                                           | replaced in the same folder       | removed                                                          |
| Start menu and desktop shortcut `Skribly`                                                                                                              | the installer                                                           | kept                              | removed                                                          |
| the uninstall entry (`…\CurrentVersion\Uninstall\<GUID>` in HKCU or HKLM)                                                                              | the installer                                                           | the same entry, by the fixed GUID | removed                                                          |
| `%LOCALAPPDATA%\skribly-agent-updater\installer.exe`                                                                                                   | the installer, a copy of itself for smaller updates                     | replaced                          | **removed** by `build/installer.nsh`                             |
| `%LOCALAPPDATA%\skribly-agent-updater\pending\`                                                                                                        | the updater, the downloaded update                                      | replaced by the next one          | **removed** by `build/installer.nsh`                             |
| `HKCU\Software\Classes\skribly`, `…\skryba` (link handlers)                                                                                            | the app, at every start                                                 | rewritten                         | **removed** by `build/installer.nsh`                             |
| `%LOCALAPPDATA%\Skribly\bin\skribly.cmd` (or `%LOCALAPPDATA%\Skryba\bin\`)                                                                             | Settings → Install the `skribly` command                                | rewritten to the new app          | **removed** by `build/installer.nsh`, with its folder when empty |
| `%APPDATA%\Skribly Agent\`                                                                                                                             | the app (data folder; its key is protected by Windows for your account) | kept                              | stays                                                            |

**Update**: electron-updater downloads the installer `latest.yml` names into `skribly-agent-updater\pending` and runs it
silently. The installer finds the installed version by the fixed GUID, runs its uninstaller with `--updated` (which
keeps the shortcuts, the command and the link handlers: the hook in `build/installer.nsh` does nothing then) and
installs into the same folder, so Apps lists one Skribly Agent.

**Portable** (`Skribly-Portable-x64.exe`): nothing is installed; it unpacks itself into `%TEMP%` while it runs and uses
the same data folder and `~/.skribly`. Delete the `.exe` to remove it.

**Remove everything** after the uninstall (your data included), in PowerShell:

```powershell
Remove-Item -Recurse -Force "$env:APPDATA\Skribly Agent", "$env:USERPROFILE\.skribly" -ErrorAction SilentlyContinue
```

Not verified here (needs Windows). After an uninstall each of these prints `False`:

```powershell
Test-Path "$env:LOCALAPPDATA\Skribly\bin\skribly.cmd"; Test-Path "$env:LOCALAPPDATA\skribly-agent-updater"
Test-Path "HKCU:\Software\Classes\skribly"; Test-Path "HKCU:\Software\Classes\skryba"
```

After installing one version over another, this lists exactly one entry:

```powershell
Get-ChildItem HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall, HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall |
  Get-ItemProperty | Where-Object DisplayName -like 'Skribly*' | Select-Object DisplayName, DisplayVersion, InstallLocation
```

Installing once for yourself and once for all users makes two installs, one per scope; uninstall the one you do not
want from Apps. The hook's script compiles with the makensis electron-builder downloads (verified here); its run on
Windows is not.

## Linux: deb and rpm

Install: `sudo apt install ./Skribly-linux-amd64.deb` or `sudo dnf install ./Skribly-linux-x86_64.rpm`.

| Path                                                                                                                                                                     | Created by                                          | Update                                                              | Uninstall (`sudo apt remove skribly-agent`, `sudo dnf remove skribly-agent`) |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `/opt/Skribly Agent/`                                                                                                                                                    | the package                                         | replaced                                                            | removed                                                                      |
| `/usr/bin/skribly-agent` (a link, through `update-alternatives` when present)                                                                                            | the package's after-install script                  | **kept** (`build/linux/after-remove.sh` does nothing on an upgrade) | removed, also when it is left dangling                                       |
| `/usr/share/applications/skribly-agent.desktop` (with the `skribly` and `skryba` link handlers), `/usr/share/icons/hicolor/*/apps/skribly-agent.png`                     | the package                                         | replaced                                                            | removed                                                                      |
| `/etc/apparmor.d/skribly-agent`                                                                                                                                          | the after-install script, on Ubuntu 24.04 and later | replaced                                                            | removed and unloaded                                                         |
| `~/.config/Skribly Agent/`                                                                                                                                               | the app (data folder)                               | kept                                                                | stays                                                                        |
| a keyring item named after the app (`… Safe Storage`; the exact label is not verified here: `secret-tool search --all xdg:schema chrome_libsecret_os_crypt_password_v2`) | the app, for its secrets                            | kept                                                                | stays                                                                        |
| `~/.cache/skribly-agent-updater/`                                                                                                                                        | the updater, the downloaded package                 | replaced by the next one                                            | stays                                                                        |
| `~/.local/bin/skribly`                                                                                                                                                   | Settings → Install the `skribly` command            | rewritten to the new app                                            | stays, and fails until removed                                               |
| `~/.config/mimeapps.list` lines for `x-scheme-handler/skribly`, `skryba` (not verified here: `grep skribly ~/.config/mimeapps.list`)                                     | the app, at start                                   | kept                                                                | stay; harmless without the desktop file                                      |

**Update**: electron-updater downloads the new `.deb` or `.rpm` into `~/.cache/skribly-agent-updater` and installs it
with the package manager (it asks for the administrator password once). The package replaces the previous version;
the former `skryba-agent-workflow` package is replaced too.

The after-remove script is Skribly's own because rpm runs the old package's `%postun` after the new package's `%post`
(with `$1` = 1), and electron-builder's default script then removed the `/usr/bin/skribly-agent` link the update had
just made. dpkg calls the old `postrm` with `upgrade`, which the script also ignores. Verified here: the script, filled
in as electron-builder fills it, makes no `update-alternatives` call for `1`, `2`, `upgrade`, `failed-upgrade` and
`abort-upgrade` and removes the link for `0`, `remove` and `purge` (`test/installer-scripts.test.ts`).

Not verified here (needs Fedora for rpm, Debian or Ubuntu for deb, and two builds with different versions):

```bash
sudo dnf install ./Skribly-1.1.0-x86_64.rpm && sudo dnf install ./Skribly-1.1.1-x86_64.rpm
readlink -f /usr/bin/skribly-agent           # /opt/Skribly Agent/skribly-agent
sudo dnf remove skribly-agent && ls -l /usr/bin/skribly-agent /etc/apparmor.d/skribly-agent   # both: No such file
# the same with apt: sudo apt install ./Skribly-1.1.0-amd64.deb, then ./Skribly-1.1.1-amd64.deb, then sudo apt remove skribly-agent
```

## Linux: AppImage

Nothing is installed: the AppImage is one file wherever you put it. The app uses the same data folder, keyring item,
`~/.skribly` and `~/.local/bin/skribly` as above. An update downloads the new AppImage into
`~/.cache/skribly-agent-updater` and replaces the file in place. Menu entries appear only if you add them yourself or
with a tool such as AppImageLauncher.

**Remove everything** on Linux, after removing the package or the AppImage (your data included):

```bash
rm -rf ~/.config/Skribly\ Agent ~/.cache/skribly-agent-updater
rm -f ~/.local/bin/skribly ~/.local/bin/skryba
rm -rf ~/.skribly   # check ~/.skribly/worktrees for work you want to keep first
```

and delete the app's `Safe Storage` item in your keyring app (GNOME: Passwords and Keys).
