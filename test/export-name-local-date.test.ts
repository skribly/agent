/*
 * The save dialogs for the network ledger and the data export suggest a file name with today's date. The date came
 * from the UTC clock, so in a time zone east of UTC the suggested name carried yesterday's date shortly after
 * midnight, and west of UTC tomorrow's date shortly before midnight.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const dialogs = vi.hoisted(() => ({ paths: [] as string[] }))
vi.mock('electron-updater', () => ({
  default: { autoUpdater: { on: () => undefined, setFeedURL: () => undefined, checkForUpdates: async () => undefined } }
}))
vi.mock('electron', async () => {
  const stub = await import('./helpers/electron')
  const dialog = {
    ...stub.dialog,
    showSaveDialog: async (...args: unknown[]) => {
      const options = args.find((a) => a && typeof a === 'object' && 'defaultPath' in a) as { defaultPath: string }
      dialogs.paths.push(options.defaultPath)
      return { canceled: true, filePath: undefined }
    }
  }
  return { ...stub, default: { ...stub, dialog }, dialog }
})

const zone = process.env.TZ
afterEach(() => {
  vi.useRealTimers()
  dialogs.paths.length = 0
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
  delete process.env.SKRIBLY_DATA_DIR
})

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

function dataFolder(): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-export-name-'))
  dirs.push(dir)
  process.env.SKRIBLY_DATA_DIR = dir
}

describe('suggested export file names', () => {
  it('carry the local date shortly after midnight east of UTC', async () => {
    process.env.TZ = 'Europe/Warsaw'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T23:30:00Z'))
    dataFolder()
    const { exportNetworkLedger } = await import('../src/main/services/ledger-export')
    await exportNetworkLedger('json')
    const { transferExport } = await import('../src/main/services/transfer/service')
    await transferExport(['settings'])
    expect(dialogs.paths).toEqual(['skribly-network-ledger-2026-12-15.json', 'skribly-export-2026-12-15.zip'])
  })

  it('carry the local date shortly before midnight west of UTC', async () => {
    process.env.TZ = 'America/New_York'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-15T03:30:00Z'))
    dataFolder()
    const { exportNetworkLedger } = await import('../src/main/services/ledger-export')
    await exportNetworkLedger('csv')
    expect(dialogs.paths).toEqual(['skribly-network-ledger-2026-12-14.csv'])
  })
})
