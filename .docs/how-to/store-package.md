# Microsoft Store package

A package (MSIX) for the Microsoft Store, built beside the installers and not part of a release yet. Microsoft signs
every package published in the Store again, so an app installed from there never meets SmartScreen or Smart App Control
([code signing options](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options)), and an
account of an individual developer is free
([registration](https://learn.microsoft.com/windows/apps/publish/whats-new-individual-developer)).

← [Documentation index](../README.md) · [Code signing](code-signing.md)

## What is ready

| Part                               | What it does                                                                                                                                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build/store/electron-builder.yml` | the configuration; it extends `electron-builder.yml` and leaves the release targets alone                                                                                                                             |
| `build/store/appxmanifest.xml`     | the manifest. Virtual AppData and registry are off: agents the app installs and `PATH` entries their installers add would otherwise exist only inside the package. That needs the capability `unvirtualizedResources` |
| `build/appx/`                      | the tiles, drawn by `npm run icons`                                                                                                                                                                                   |
| `src/main/services/updater.ts`     | the package never asks GitHub for updates; the Store updates it                                                                                                                                                       |
| `.github/workflows/store-test.yml` | builds the package, signs it with a certificate of that run, installs it, runs the app from it and checks that it writes to the real `%APPDATA%`                                                                      |

Build it on Windows: `npm run build`, then
`npx electron-builder --win appx --x64 --config build/store/electron-builder.yml --publish never`.

## What the owner does

1. Open https://storedeveloper.microsoft.com and choose **Individual developer (free)**. Other entry points may still
   ask for the former fee. Microsoft asks for an identity document and a selfie.
2. In Partner Center reserve the name **Skribly Agent** as an MSIX app. Its **Product identity** page shows
   `Package/Identity/Name`, `Package/Identity/Publisher` and `Package/Properties/PublisherDisplayName`.
3. Put those three values into `build/store/electron-builder.yml` (`identityName`, `publisher`,
   `publisherDisplayName`). They are public, not secrets.
4. Upload the package, without a signature, and the texts below. The submission goes through Microsoft's review, which
   can refuse it.

## Texts for the submission

- **Category:** Developer tools. **Price:** free. **Privacy policy:** the
  [privacy sheet](https://github.com/skribly/agent/blob/main/.docs/reference/privacy.md).
- **Why `runFullTrust`:** Skribly Agent is a desktop (Electron) app that starts the coding agents, git and terminals a
  developer already has on the computer.
- **Why `unvirtualizedResources`:** the app installs command line tools on the person's request (for example with npm or
  the tool's own installer). They belong to the person, not to the package, and have to stay visible to terminals and
  editors outside it and after the app is removed.

## Known limits

- The Settings command that installs `skribly` for other terminals writes the path of the running version, and the
  folder of a Store app changes with every update. Terminals inside the app are not affected. The package has the
  command alias `skribly-agent.exe`, which keeps its name, for a later fix.
- **Settings → Updates** still describes the GitHub route next to the note that the Store updates this copy.
- An installed copy from the `.exe` and the Store copy share the same data folder; use one of them.
- Only x64 is tested. For arm64 add `--arm64` after the `node-pty` step of `release.yml`.
