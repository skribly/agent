/*
 * Tests of settingsSet and activityConfigSet, called through the IPC dispatcher: a patch that is not an object, or is a
 * list, is refused with "Niepoprawne ustawienia." instead of "Cannot use 'in' operator to search for 'controlApi' in 5",
 * and a list is no longer spread into the saved settings as numbered keys. An object patch still works.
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

describe.each(['settingsSet', 'activityConfigSet'])('%s patch', (method) => {
  it('refuses a patch that is not an object', async () => {
    await expect(invoke(method, [5])).rejects.toThrow('Niepoprawne ustawienia.')
    await expect(invoke(method, [null])).rejects.toThrow('Niepoprawne ustawienia.')
    await expect(invoke(method, [undefined])).rejects.toThrow('Niepoprawne ustawienia.')
    await expect(invoke(method, ['x'])).rejects.toThrow('Niepoprawne ustawienia.')
    await expect(invoke(method, [['a', 'b']])).rejects.toThrow('Niepoprawne ustawienia.')
  })

  it('still accepts an empty object patch', async () => {
    await expect(invoke(method, [{}])).resolves.toBeDefined()
  })
})

describe('settingsSet with a list', () => {
  it('does not save numbered keys', async () => {
    await expect(invoke('settingsSet', [['a']])).rejects.toThrow('Niepoprawne ustawienia.')
    const saved = (await invoke('settingsSet', [{}])) as Record<string, unknown>
    expect(Object.keys(saved)).not.toContain('0')
  })
})
