/*
 * Tests of attachmentSave, called through the IPC dispatcher: file data that is not a text in base64 is refused with
 * "Niepoprawne dane pliku." instead of "The first argument must be of type string or an instance of Buffer...". A name that
 * is not a text is refused with "Niepoprawna nazwa pliku.", and base64 text is still saved.
 */
import fs from 'node:fs'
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

describe('attachmentSave data', () => {
  it('refuses file data that is not a text', async () => {
    await expect(invoke('attachmentSave', ['a.txt', null])).rejects.toThrow('Niepoprawne dane pliku.')
    await expect(invoke('attachmentSave', ['a.txt', 5])).rejects.toThrow('Niepoprawne dane pliku.')
    await expect(invoke('attachmentSave', ['a.txt', { a: 1 }])).rejects.toThrow('Niepoprawne dane pliku.')
  })

  it('refuses a name that is not a text and still saves base64 text', async () => {
    await expect(invoke('attachmentSave', [['a.txt'], 'aGk='])).rejects.toThrow('Niepoprawna nazwa pliku.')
    const file = (await invoke('attachmentSave', ['a.txt', Buffer.from('hi').toString('base64')])) as string
    expect(fs.readFileSync(file, 'utf8')).toBe('hi')
  })
})
