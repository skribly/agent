/*
 * This module provides Electron test setup and process helpers for integration tests.
 * Test cases use it to create temporary application environments and invoke Electron behavior.
 *
 * It stands in for the `electron` module in Node tests: main process modules import it at the top of the file,
 * but the functions tested here touch no windows, sessions or dialogs. safeStorage offers only the asynchronous API
 * the app uses and reports encryption as unavailable, so a test never reaches a real keychain; test/secrets.test.ts
 * replaces it with a controllable fake.
 */

import os from 'node:os'

const noop = () => undefined

export const app = {
  getPath: () => os.tmpdir(),
  getAppPath: () => process.cwd(),
  getVersion: () => '0.0.0-test',
  isPackaged: false,
  on: noop,
  removeListener: noop,
  dock: undefined
}

export const BrowserWindow = { getAllWindows: () => [], getFocusedWindow: () => null }
export const Notification = { isSupported: () => false }
export const dialog = { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) }
export const session = { fromPartition: () => ({ on: noop }) }
export const safeStorage = {
  isAsyncEncryptionAvailable: async () => false,
  encryptStringAsync: async (s: string) => Buffer.from(s),
  decryptStringAsync: async (b: Buffer) => ({ result: b.toString(), shouldReEncrypt: false }),
  getSelectedStorageBackend: () => 'unknown'
}
export const shell = { openExternal: async () => undefined }
export const ipcMain = { handle: noop, on: noop }

export default { app, BrowserWindow, Notification, dialog, session, safeStorage, shell, ipcMain }
