/*
 * Tests of herdrPrompt, called through the IPC dispatcher: a prompt text that is not a text is refused with the message for
 * an empty prompt, "Wpisz polecenie dla agenta.", instead of "text.trim is not a function". The pane id is checked first,
 * so these tests use a pane id that the service accepts.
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

describe('herdrPrompt text', () => {
  it('refuses a prompt that is not a text', async () => {
    await expect(invoke('herdrPrompt', ['w1:p1', 5])).rejects.toThrow('Wpisz polecenie dla agenta.')
    await expect(invoke('herdrPrompt', ['w1:p1', ['x']])).rejects.toThrow('Wpisz polecenie dla agenta.')
    await expect(invoke('herdrPrompt', ['w1:p1', null])).rejects.toThrow('Wpisz polecenie dla agenta.')
    await expect(invoke('herdrPrompt', ['w1:p1', '   '])).rejects.toThrow('Wpisz polecenie dla agenta.')
  })
})
