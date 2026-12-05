/*
 * electron-builder `afterPack` hook that flips the Electron fuses of every packaged app, with the
 * @electron/fuses version pinned in package.json rather than the older one electron-builder carries.
 *
 * Off: RunAsNode (the binary ignores ELECTRON_RUN_AS_NODE, so it is no general Node runner; the `skribly` command uses
 * the app's headless `--skribly-cli` mode instead, .docs/adr/0001-cli-without-run-as-node.md),
 * EnableNodeCliInspectArguments (no --inspect) and EnableNodeOptionsEnvironmentVariable (NODE_OPTIONS is ignored).
 * On: EnableCookieEncryption, EnableEmbeddedAsarIntegrityValidation (electron-builder embeds the asar hash on macOS and
 * Windows) and OnlyLoadAppFromAsar (the native node-pty stays in asarUnpack, which the fuse allows). The other fuses
 * keep Electron's defaults. electron-builder signs after this hook; on macOS the hook first restores the ad-hoc
 * signature that flipping the fuses breaks, so an unsigned arm64 build still starts.
 */
import path from 'node:path'
import { flipFuses, FuseV1Options, FuseVersion } from '@electron/fuses'

export const FUSES = {
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableCookieEncryption]: true,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true
}

export function fuseTarget(context) {
  const { appOutDir, electronPlatformName, packager } = context
  if (electronPlatformName === 'darwin' || electronPlatformName === 'mas')
    return path.join(appOutDir, `${packager.appInfo.productFilename}.app`)
  if (electronPlatformName === 'win32') return path.join(appOutDir, `${packager.appInfo.productFilename}.exe`)
  return path.join(appOutDir, packager.executableName)
}

export function fuseConfig(context) {
  const darwin = context.electronPlatformName === 'darwin' || context.electronPlatformName === 'mas'
  return { version: FuseVersion.V1, resetAdHocDarwinSignature: darwin, ...FUSES }
}

export default async function afterPack(context) {
  await flipFuses(fuseTarget(context), fuseConfig(context))
}
