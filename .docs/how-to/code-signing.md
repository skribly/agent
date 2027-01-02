# Code signing, free paths and what stays unsigned

Skribly Agent is not signed with a paid certificate: no Apple Developer ID ($99 a year) and no paid Authenticode
certificate. This page says what that means for people who install it, which routes open the app with no warning
anyway, what every other route costs, and how to apply for the free one that signs: SignPath Foundation, for the
Windows installers.

← [Documentation index](../README.md) · [Updates and releases](updates-and-releases.md)

## What an unsigned app meets, and why the one-line installers avoid it

Both warnings come from a mark the browser puts on a download, not from the file itself:

| System  | The mark                                          | What it causes                                                         | Who sets it                                    |
| ------- | ------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------- |
| macOS   | the `com.apple.quarantine` extended attribute     | Gatekeeper's "Apple could not verify…" dialog on the first start       | browsers, Mail, AirDrop; not `curl`            |
| Windows | the `Zone.Identifier` stream (Mark of the Web)    | SmartScreen's "Windows protected your PC" when the installer is opened | browsers; not `Invoke-WebRequest`, Scoop, curl |
| Linux   | none; a downloaded AppImage just lacks `chmod +x` | the file does not start until it is made executable                    | -                                              |

So a download made by a command line tool shows no warning, while the code is exactly the same file, checked against
the same `SHA256SUMS.txt`. The routes that use this, each tested:

| Route                                                    | Proof                                                                                                                                                                                                                                                 |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `curl -fsSL https://agent.skribly.pl/install.sh \| bash` | macOS: run on an Apple Silicon Mac into a scratch folder: no quarantine attribute, `codesign --verify --deep --strict` passes (ad-hoc), the binary runs; CI on macOS, Ubuntu (deb, AppImage) and Fedora (rpm) in `.github/workflows/install-test.yml` |
| `irm https://agent.skribly.pl/install.ps1 \| iex`        | CI on Windows PowerShell 5.1 and PowerShell 7: `Invoke-WebRequest` writes no `Zone.Identifier`, the silent per-user install lands in HKCU                                                                                                             |
| `brew install --cask skribly/tap/skribly-agent`          | the cask removes the quarantine flag after install; tested locally and by the tap's own workflow                                                                                                                                                      |
| `scoop install skribly/skribly-agent`                    | the bucket's workflow installs it and checks the file has no `Zone.Identifier`                                                                                                                                                                        |

The macOS app has an ad-hoc signature (`build/fuses.mjs` restores it after the fuses are flipped). Apple Silicon runs
nothing without at least that; a broken one would read "is damaged" instead of "could not verify".

For a browser download the first-run steps stay in [Getting started](getting-started.md#installation).

## Every route, and what it costs

Checked against the official pages on 2027-01-01.

| Route                                    | Cost                                                                                | Warning for the person who installs                                                                                                                                 | State                                                                        |
| ---------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| The one-line installers, Homebrew, Scoop | free                                                                                | none                                                                                                                                                                | published                                                                    |
| winget                                   | free                                                                                | none: for a package of its reviewed source winget marks the verified installer as trusted ([source][winget-motw])                                                   | manifests written and tested by `winget-test.yml`; submitting is the owner's |
| Microsoft Store (MSIX)                   | free, also the account of an individual developer ([registration][store])           | none: Microsoft signs the package again ([options][ms-options])                                                                                                     | needs a package that works as MSIX and the owner's account                   |
| SignPath Foundation, the `.exe` files    | free for an open-source project it accepts ([terms][signpath])                      | fewer, not none: the file shows a verified publisher, and SmartScreen still warns until the certificate or the file has a reputation ([reputation][ms-smartscreen]) | the `sign` job is ready; applying is the owner's                             |
| Azure Artifact Signing                   | about $9.99 a month; individuals only in the USA and Canada ([options][ms-options]) | as above                                                                                                                                                            | not open to an individual in Poland                                          |
| A certificate of a public CA (OV)        | $150 to $300 a year                                                                 | as above; an EV certificate ($400 and more) no longer skips SmartScreen                                                                                             | paid, not used                                                               |
| Apple Developer ID and notarization      | $99 a year; the fee waiver excludes individuals ([waiver][apple-waiver])            | removes "Apple could not verify…" for a browser download. Nothing free does that on macOS                                                                           | paid, not used                                                               |

What follows from the same pages:

- SmartScreen counts the reputation of an unsigned file from zero for every version, so waiting does not help a project
  that releases often. There is no form to ask for a review; only downloads build it.
- Smart App Control of Windows 11, where it is on, blocks unknown unsigned programs on every route above except the
  Store ([overview][sac]). Only a signature or the Store helps there. The `sign` job signs the installers and the
  portable file, not `Skribly Agent.exe` inside them, so this needs a further step once SignPath accepts the project.
- Homebrew's own cask repository drops casks that fail Gatekeeper since September 2026 ([Homebrew 6.0.0][brew]), so an
  unsigned app cannot be there. The project's own tap is not that repository, and a full cask name needs no separate
  `brew trust` ([tap trust][brew-trust]).

[winget-motw]: https://github.com/microsoft/winget-cli/blob/master/src/AppInstallerCLICore/Workflows/DownloadFlow.cpp
[store]: https://learn.microsoft.com/windows/apps/publish/whats-new-individual-developer
[ms-options]: https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options
[ms-smartscreen]: https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation
[signpath]: https://signpath.org/terms
[apple-waiver]: https://developer.apple.com/support/fee-waiver
[sac]: https://learn.microsoft.com/windows/apps/develop/smart-app-control/overview
[brew]: https://brew.sh/2026/06/11/homebrew-6.0.0/
[brew-trust]: https://docs.brew.sh/Tap-Trust

## SignPath Foundation, step by step

Applying is the owner's: it asks for the project's owner, an account with multi-factor authentication and a promise to
follow the terms. Everything else is ready.

### Does Skribly Agent qualify?

Checked against the terms on 2027-01-01. SignPath also looks at the reputation of a project once, when it applies; the
repository is public only since 2026-12-05, so a refusal for now is possible and costs nothing:

| Condition                                                                | Skribly Agent                                                                                                                            |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| OSI licence for every component, no commercial dual licence              | MIT; `@skribly/core` and `@skribly/ui` in `vendor/` are MIT too; dependencies pass `.tools/check-licenses.mjs`                           |
| no proprietary code                                                      | none in the repository                                                                                                                   |
| actively maintained, the signed version already released                 | yes; releases come from tags on `main`                                                                                                   |
| built from source in a verifiable way                                    | the `Release` workflow builds on GitHub-hosted runners from the tag; SignPath verifies the artifact came from that run                   |
| functionality described on the download page                             | agent.skribly.pl                                                                                                                         |
| a "Code signing policy" on the home and download pages, with team roles  | to add when SignPath asks (text below)                                                                                                   |
| privacy policy; data sent elsewhere is disclosed and can be switched off | the [Privacy sheet](../reference/privacy.md); update checks can be switched off; **No network calls by the app** switches every call off |
| multi-factor authentication for every team member                        | to confirm for each member of `skribly/agent`                                                                                            |
| uninstall instructions or automation                                     | the NSIS uninstaller; [Install footprint](../reference/install-footprint.md)                                                             |

One point to check before applying: the terms ask that a transfer of data to a place the user did not choose is shown
during installation too. The update check is the only such call and is listed in the privacy sheet; if SignPath asks,
a line on the installer's finish page is the fix.

### The application text

Paste into the form at https://signpath.org/apply (fields as the form names them):

- **Project name:** Skribly Agent
- **Repository:** https://github.com/skribly/agent
- **Home page:** https://agent.skribly.pl/
- **Licence:** MIT
- **Description:** Skribly Agent is a desktop IDE built around AI coding agents. It runs the coding agents a developer
  already has (Claude Code, Codex, Cursor Agent, Gemini CLI and others) side by side with tracker tasks, git,
  pipelines, skills and audits in one window. It is local first: no account, no server of its own, no telemetry.
- **What will be signed:** the Windows NSIS installers (`Skribly-Setup-<version>.exe`, `-x64.exe`, `-arm64.exe`) and
  the portable build (`Skribly-Portable-<version>-x64.exe`), built by the `Release` workflow of the repository on
  GitHub-hosted runners from a tag `v<version>` on `main`.
- **Build system:** GitHub Actions (`.github/workflows/release.yml`); the `sign` job submits the workflow artifact with
  SignPath's GitHub action and waits for manual approval.
- **Release cadence:** a release every few weeks; installed apps update themselves from the GitHub Releases.

### The code signing policy, for the README and agent.skribly.pl

Add this once SignPath approves the project (not before, so the page never claims a signature it does not have):

> **Code signing policy**
>
> Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
> [SignPath Foundation](https://signpath.org).
>
> - Committers and reviewers: [members of skribly](https://github.com/orgs/skribly/people)
> - Approvers: [owners of skribly](https://github.com/orgs/skribly/people?query=role%3Aowner)
>
> Privacy policy: this program will not transfer any information to other networked systems unless specifically
> requested by the user or the person installing or operating it, except the update check against the GitHub
> Releases of skribly/agent, which can be switched off in Settings → Updates. The full list is the
> [Privacy sheet](https://github.com/skribly/agent/blob/main/.docs/reference/privacy.md).

### Turning it on in the release workflow

The `sign` job of `.github/workflows/release.yml` is already there and is skipped while the repository has no SignPath
variables. Once SignPath has set up the organisation, the project and a signing policy:

1. In SignPath: create the project `agent` with the GitHub trusted build system, an artifact configuration that signs
   the `.exe` files at the root of the zip, and a signing policy (for example `release-signing`) with manual approval.
2. In the repository: `gh variable set SIGNPATH_ORGANIZATION_ID -R skribly/agent`, `gh variable set
SIGNPATH_PROJECT_SLUG -R skribly/agent --body agent`, `gh variable set SIGNPATH_POLICY_SLUG -R skribly/agent --body
release-signing`, and the CI user's API token as a secret: `gh secret set SIGNPATH_API_TOKEN -R skribly/agent`.
3. The next tag builds as before, then the `sign` job uploads the `.exe` files as the artifact `unsigned-win`, SignPath
   signs them after the approver approves in SignPath, the job checks each signature with `Get-AuthenticodeSignature`,
   and `node scripts/win-signed.mjs signed release` puts the signed files back, builds the `.blockmap` files again and
   writes the new SHA-512 and size into `latest.yml`, so automatic updates accept them. The publish job then takes the
   signed files in place of the unsigned ones, and `SHA256SUMS.txt` is written over the signed bytes.

The variables switch it off again. A failed or refused signature stops the release before anything is published.
