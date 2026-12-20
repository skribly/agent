/*
 * Tests of termCreate, called through the IPC dispatcher: options that are not an object with a text kind and folder, or
 * with a text field such as the prompt or the name set to a number, a list or an object, are refused with "Niepoprawne
 * ustawienia terminala." before any terminal is started, instead of errors such as "Cannot read properties of undefined
 * (reading 'startsWith')". Only refused options are used, so no terminal is started.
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

const MESSAGE = 'Niepoprawne ustawienia terminala.'

describe('termCreate options', () => {
  it('refuses options that are not an object with a text kind and folder', async () => {
    await Promise.all(
      [
        null,
        undefined,
        5,
        ['shell'],
        {},
        { kind: 'shell' },
        { kind: 5, cwd: '/tmp' },
        { kind: 'shell', cwd: ['/tmp'] }
      ].map((opts) => expect(invoke('termCreate', [opts])).rejects.toThrow(MESSAGE))
    )
  })

  it('refuses text fields that hold a number, a list or an object', async () => {
    await Promise.all(
      [{ prompt: 5 }, { name: ['a'] }, { projectId: { a: 1 } }, { command: 7 }, { id: [] }].map((extra) =>
        expect(invoke('termCreate', [{ kind: 'shell', cwd: '/tmp', ...extra }])).rejects.toThrow(MESSAGE)
      )
    )
  })
})
