/*
 * Tests of transferExport, called through the IPC dispatcher: a value for the sections that is not a list is
 * refused with "Niepoprawna lista sekcji." instead of "sections.includes is not a function" from the export service.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => {
  const base = await import('./helpers/electron')
  return {
    ...base,
    dialog: {
      ...(base as { dialog?: object }).dialog,
      showSaveDialog: async () => ({ canceled: true, filePath: undefined })
    },
    ipcMain: {
      handle: (_name: string, fn: unknown) => {
        ;(globalThis as Record<string, unknown>).testInvoke = fn
      },
      on: () => undefined
    }
  }
})
vi.mock('electron-updater', () => ({
  default: { autoUpdater: { on: () => undefined } },
  autoUpdater: { on: () => undefined }
}))
const { registerIpc } = await import('../src/main/ipc')

registerIpc('file:///app/index.html')
const invoke = (method: string, args: unknown[]) =>
  ((globalThis as Record<string, unknown>).testInvoke as (e: unknown, m: string, a: unknown[]) => Promise<unknown>)(
    { senderFrame: { url: 'file:///app/index.html' } },
    method,
    args
  )

describe('transferExport sections', () => {
  it('refuses sections that are not a list', async () => {
    await expect(invoke('transferExport', [5])).rejects.toThrow('Niepoprawna lista sekcji.')
    await expect(invoke('transferExport', [{ includes: () => true }])).rejects.toThrow('Niepoprawna lista sekcji.')
    await expect(invoke('transferExport', ['settings'])).rejects.toThrow('Niepoprawna lista sekcji.')
    await expect(invoke('transferExport', [null])).rejects.toThrow('Niepoprawna lista sekcji.')
  })

  it('passes a list on to the export', async () => {
    await expect(invoke('transferExport', [['settings']])).resolves.toBeNull()
  })
})
