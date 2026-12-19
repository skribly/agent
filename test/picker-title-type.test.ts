/*
 * Tests of pickFiles and pickFolder, called through the IPC dispatcher: a dialog title that is not a text is left out, so
 * the dialog opens with its default title, instead of failing with "text.replace is not a function" in the translation of
 * the title. Without a title the dialogs are cancelled by the test mock and return an empty list and null.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => {
  const base = await import('./helpers/electron')
  return {
    ...base,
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

describe('picker titles', () => {
  it('opens the file picker with the default title when the title is not a text', async () => {
    await expect(invoke('pickFiles', [5])).resolves.toEqual([])
    await expect(invoke('pickFiles', [['x']])).resolves.toEqual([])
    await expect(invoke('pickFiles', [{ a: 1 }])).resolves.toEqual([])
    await expect(invoke('pickFiles', ['Wybierz pliki'])).resolves.toEqual([])
  })

  it('opens the folder picker with the default title when the title is not a text', async () => {
    await expect(invoke('pickFolder', [5])).resolves.toBeNull()
    await expect(invoke('pickFolder', [['x']])).resolves.toBeNull()
    await expect(invoke('pickFolder', [{ a: 1 }])).resolves.toBeNull()
  })
})
