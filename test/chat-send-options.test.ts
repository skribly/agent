/*
 * Tests of the options of chatSend, called through the IPC dispatcher: options that are not an object, such as null, are
 * refused with "Brak rozmowy.", the message chatNextPrompt already uses, instead of an unhandled rejection
 * "Cannot read properties of null (reading 'chatId')" from the chat service, which chatSend starts without waiting.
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

describe('chatSend options', () => {
  it('refuses options that are not an object', async () => {
    await expect(invoke('chatSend', [null])).rejects.toThrow('Brak rozmowy.')
    await expect(invoke('chatSend', [undefined])).rejects.toThrow('Brak rozmowy.')
    await expect(invoke('chatSend', ['text'])).rejects.toThrow('Brak rozmowy.')
  })

  it('leaves no unhandled rejection behind', async () => {
    const seen: unknown[] = []
    const onReject = (reason: unknown) => seen.push(reason)
    process.on('unhandledRejection', onReject)
    await invoke('chatSend', [null]).catch(() => undefined)
    await new Promise((r) => setTimeout(r, 50))
    process.off('unhandledRejection', onReject)
    expect(seen).toEqual([])
  })
})
