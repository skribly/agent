/*
 * Tests of taskLabelsSet, called through the IPC dispatcher: labels that are neither a text nor a list are refused with
 * "Niepoprawne etykiety.", and items of a list that are not texts are skipped, instead of "input.split is not a function"
 * or "Cannot read properties of null (reading 'split')". A text and a list of texts still set the labels.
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

describe('taskLabelsSet labels', () => {
  it('refuses labels that are neither a text nor a list', async () => {
    await expect(invoke('taskLabelsSet', ['t1', 'ABC-1', 5])).rejects.toThrow('Niepoprawne etykiety.')
    await expect(invoke('taskLabelsSet', ['t1', 'ABC-1', null])).rejects.toThrow('Niepoprawne etykiety.')
    await expect(invoke('taskLabelsSet', ['t1', 'ABC-1', { a: 1 }])).rejects.toThrow('Niepoprawne etykiety.')
  })

  it('skips list items that are not texts and keeps texts and lists of texts', async () => {
    await expect(invoke('taskLabelsSet', ['t1', 'ABC-2', ['bug', 5, null]])).resolves.toMatchObject({
      't1:ABC-2': ['bug']
    })
    await expect(invoke('taskLabelsSet', ['t1', 'ABC-3', 'one, two'])).resolves.toMatchObject({
      't1:ABC-3': ['one', 'two']
    })
  })
})
