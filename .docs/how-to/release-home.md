# Release home

Skribly Agent is released from its own public repository, `skribly/agent`: the source is public under the MIT licence,
and the installers are the GitHub Releases of the same repository. There is no separate release repository and no
publish token. This page says what a release holds, what the owner sets up once and what older installs need.

← [Documentation index](../README.md) · [Updates and releases](updates-and-releases.md)

## What a release holds

| Part          | Content                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Tag           | `v<version>` on `main`, equal to the `package.json` version; `v<version>-beta.<n>` for a prerelease                         |
| Release files | the installers under versioned and fixed names, the macOS zips, `.blockmap` files, `latest*.yml`, `SHA256SUMS.txt`          |
| Release notes | the `CHANGELOG.md` section of the version and the install notes for an unsigned app, in Polish and English                  |
| Kind          | a full release is marked latest; a `-beta` tag makes a prerelease, which only the **Test releases (beta)** channel installs |

The fixed names are listed in [Updates and releases](updates-and-releases.md#download-names). Installed apps read
`latest.yml`, `latest-mac.yml` and `latest-linux.yml` with no token: from the latest full release on the stable channel,
and from the newest release, prereleases included, on the beta channel. The site's download page links
`https://github.com/skribly/agent/releases/latest/download/<fixed name>`.

Only the `Release` workflow of the repository makes a release, with the `GITHUB_TOKEN` of its own run
(`contents: write` in the publish job only). Nothing outside the repository holds a key to it.

## Setting it up (the owner, once)

Every step needs the owner's account; nothing here is run by an agent.

1. Make the repository public (`gh repo edit skribly/agent --visibility public --accept-visibility-change-consequences`)
   after the history and the files have been checked for anything private.
2. Switch Actions on and let workflows write releases only where the workflow asks for it:
   `gh api -X PUT repos/skribly/agent/actions/permissions -F enabled=true -f allowed_actions=all`, and keep
   **Settings → Actions → General → Workflow permissions** at "Read repository contents" (the publish job asks for
   `contents: write` itself). GitHub-hosted runners are free for public repositories.
3. Protect the release tags: a tag ruleset for `v*` that only the owner may create, update or delete.
4. Make the first release, `v1.1.0`, as [Updates and releases](updates-and-releases.md#versioning) describes. A trial
   run can use a tag such as `v1.1.0-beta.0`, which makes a prerelease that stable installs never see.

The former release repository `skribly/agent-releases` and the `RELEASES_TOKEN` secret are no longer used. Delete the
secret (`gh secret delete RELEASES_TOKEN -R skribly/agent`) and revoke the token.

## Older installs

An installed Skribly 1.0.x reads its former feed and does not see the releases of `skribly/agent` by itself. Install
1.1.0 once by hand from the [Releases](https://github.com/skribly/agent/releases/latest); it keeps your data, and
every later version arrives by itself.

Why, read from the code of tag `v1.0.37` and checked on 2026-12-03:

| System         | Where 1.0.37 looks for updates                                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS          | its own updater: `github.com/dawidolko/skriblyAgent/releases/latest/download/latest-mac.yml`, or, with a token saved in **Settings → Updates**, the GitHub API of the same repository |
| Windows, Linux | `electron-updater` with the `app-update.yml` of the build: a public `github` feed of `dawidolko/skrybaAgent`, or, with a saved token, a private feed of the same repository           |

Both former names lead to this repository today only through GitHub's redirect: `gh api repos/dawidolko/skrybaAgent`
and `gh api repos/dawidolko/skriblyAgent` both answer with `skribly/agent` and the same repository id. GitHub keeps
such a redirect for the repository, not for the name. Going public renames this private repository to
`skribly/agent-private` and creates a new public `skribly/agent`, so the redirects keep leading to the private
archive:

- without a token (every install of a stranger), the archive answers 404, and the app reports that it found no
  release;
- with a token (the authors' own installs), the app reads the archive, whose newest release is 1.0.37, and reports
  that it is up to date.

No 1.0.x install reaches the public releases, so the release notes of 1.1.0 (its `CHANGELOG.md` section) and the
download page say "install 1.1 once by hand". To be confirmed with a 1.0.37 install once the repository is public: a
check for updates there finds nothing newer.

## Unsigned installers

The installers are not signed, because signing certificates cost money:

- **macOS (Gatekeeper):** when macOS blocks the first start, open System Settings → Privacy & Security, scroll to
  Security and click **Open Anyway** next to Skribly Agent. If macOS says the app is damaged, run
  `xattr -dr com.apple.quarantine "/Applications/Skribly Agent.app"`. The app's own macOS updater checks the SHA-512 of
  every update before it replaces the app.
- **Windows (SmartScreen):** in "Windows protected your PC" click **More info**, then **Run anyway**.
- **Checksums:** every release has a `SHA256SUMS.txt`. In the folder with the download run
  `shasum -a 256 -c SHA256SUMS.txt --ignore-missing` (macOS), `sha256sum -c SHA256SUMS.txt --ignore-missing` (Linux) or
  `Get-FileHash .\Skribly-Setup.exe -Algorithm SHA256` (Windows PowerShell) and compare.
