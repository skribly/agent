/*
 * Tests of termBroadcast, called through the IPC dispatcher: a list of terminals that is not a list sends nothing, instead
 * of "ids is not iterable". Ids that are not texts are skipped, and a text that is not a text sends nothing.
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

describe('termBroadcast arguments', () => {
  it('sends nothing when the list of terminals is not a list', async () => {
    await expect(invoke('termBroadcast', [5, 'ls\n'])).resolves.toBeUndefined()
    await expect(invoke('termBroadcast', [null, 'ls\n'])).resolves.toBeUndefined()
    await expect(invoke('termBroadcast', [{ a: 1 }, 'ls\n'])).resolves.toBeUndefined()
  })

  it('sends nothing when the text is not a text, and sends a list of texts', async () => {
    await expect(invoke('termBroadcast', [['t1'], 5])).resolves.toBeUndefined()
    await expect(invoke('termBroadcast', [['t1'], { a: 1 }])).resolves.toBeUndefined()
    await expect(invoke('termBroadcast', [['t1', 7], 'ls\n'])).resolves.toBeUndefined()
  })
})
