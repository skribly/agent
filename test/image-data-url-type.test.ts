/*
 * Tests of imageDataUrl, called through the IPC dispatcher: a file that is not a text is refused with "To nie jest obraz.",
 * the message a file that is not an image already gets, instead of "The \"path\" argument must be of type string".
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

describe('imageDataUrl file', () => {
  it('refuses a file that is not a text', async () => {
    await expect(invoke('imageDataUrl', [['a.png']])).rejects.toThrow('To nie jest obraz.')
    await expect(invoke('imageDataUrl', [5])).rejects.toThrow('To nie jest obraz.')
    await expect(invoke('imageDataUrl', [null])).rejects.toThrow('To nie jest obraz.')
    await expect(invoke('imageDataUrl', ['notes.txt'])).rejects.toThrow('To nie jest obraz.')
  })
})
