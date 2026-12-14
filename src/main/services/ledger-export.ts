/*
 * Exports the 90-day outbound network ledger to a user-chosen JSON or CSV file through the native save dialog.
 * Separated from ledger.ts so ledger.ts stays free of Electron imports for Node-only unit tests.
 */
import fs from 'node:fs'
import { BrowserWindow, dialog } from 'electron'
import { localDay } from '@shared/usage'
import { exportLedgerText, readLedgerEntries } from './ledger'

export async function exportNetworkLedger(format: 'json' | 'csv'): Promise<string | null> {
  const ext = format === 'csv' ? 'csv' : 'json'
  const day = localDay(Date.now())
  const options = {
    title: 'Eksport rejestru sieciowego',
    defaultPath: `skribly-network-ledger-${day}.${ext}`,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
  }
  const win = BrowserWindow.getFocusedWindow()
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null
  const content = exportLedgerText(format, readLedgerEntries())
  fs.writeFileSync(result.filePath, content, { encoding: 'utf8', mode: 0o600 })
  return result.filePath
}
