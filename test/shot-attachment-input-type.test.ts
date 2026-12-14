/*
 * Tests of the image data of shotSave and the file name of attachmentSave, called through the IPC dispatcher: a value that
 * is not a text is refused with a plain message instead of "dataUrl.replace is not a function" or the Node error
 * "The "path" argument must be of type string". Texts still save a file.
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

const PNG = 'data:image/png;base64,iVBORw0KGgo='

describe('shotSave and attachmentSave input type', () => {
  it('refuses a screenshot that is not a text', async () => {
    await expect(invoke('shotSave', [null, [PNG]])).rejects.toThrow('Niepoprawne dane obrazu.')
    await expect(invoke('shotSave', [null, undefined])).rejects.toThrow('Niepoprawne dane obrazu.')
  })

  it('refuses an attachment name that is not a text', async () => {
    await expect(invoke('attachmentSave', [['a.png'], 'AAAA'])).rejects.toThrow('Niepoprawna nazwa pliku.')
  })

  it('still saves a text screenshot and a text attachment name', async () => {
    const shot = (await invoke('shotSave', [null, PNG])) as string
    expect(fs.existsSync(shot)).toBe(true)
    const file = (await invoke('attachmentSave', ['a.png', 'AAAA'])) as string
    expect(fs.existsSync(file)).toBe(true)
  })
})
