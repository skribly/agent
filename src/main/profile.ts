/*
 * Configures the Electron application profile and compatibility paths before startup.
 * It sets product metadata and prepares the application identity used by the main process.
 *
 * This module must run before any other app code (it is the first import of index.ts).
 * Changing productName moves two things that depend on the app name: the data folder (settings, tokens, sessions, cookies)
 * and the encryption key of safeStorage and of the cookies (Keychain on macOS, libsecret or KWallet on Linux). The folder
 * alone is not enough: without the old key the encrypted tokens and logins cannot be read, and the app cannot migrate keys.
 * So an existing install stays on the old folder, and the old name is given only until startup, because Electron picks the
 * password store entry before `ready`; afterwards the name can be restored. New installs use the new name and folder.
 * The default menu is built before `ready`, so its "About" and "Quit" items took the old name; they are corrected.
 * A start with its own data folder (the --user-data-dir switch or SKRIBLY_DATA_DIR, as the end-to-end checks and the
 * measurements start it) never switches to the old folder, so a test run cannot touch the profile of a real install.
 * A development build started through the fork path (fork-build.ts) takes the name with " (fork)" added, so its entry
 * in the system password store is its own and never the installed app's.
 */
import { app, Menu } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { envValue, LEGACY_PRODUCT_NAME } from './legacy'
import { FORK_APP_SUFFIX, isForkBuild } from './fork-build'

if (isForkBuild()) app.setName(`${app.getName()}${FORK_APP_SUFFIX}`)

const legacyData = path.join(app.getPath('appData'), LEGACY_PRODUCT_NAME)

const ownDataFolder = app.commandLine.hasSwitch('user-data-dir') || Boolean(envValue('DATA_DIR'))

export const usesLegacyProfile = !ownDataFolder && fs.existsSync(legacyData)

if (usesLegacyProfile) {
  const productName = app.getName()
  app.setName(LEGACY_PRODUCT_NAME)
  app.setPath('userData', legacyData)
  void (async () => {
    await app.whenReady()
    app.setName(productName)
    if (process.platform !== 'darwin') return
    const rest = Menu.getApplicationMenu()?.items.slice(1) ?? []
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, ...rest]))
  })()
}
