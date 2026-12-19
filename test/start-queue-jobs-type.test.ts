/*
 * Tests of startQueueAdd, called through the IPC dispatcher: jobs that are not a list are refused with
 * "Niepoprawna lista zadań." instead of "jobs.slice is not a function" or "Cannot read properties of null
 * (reading 'slice')", and items of the list that are not objects are skipped instead of queued.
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

describe('startQueueAdd jobs', () => {
  it('refuses jobs that are not a list', async () => {
    await expect(invoke('startQueueAdd', [5])).rejects.toThrow('Niepoprawna lista zadań.')
    await expect(invoke('startQueueAdd', [null])).rejects.toThrow('Niepoprawna lista zadań.')
    await expect(invoke('startQueueAdd', [{ slice: () => [] }])).rejects.toThrow('Niepoprawna lista zadań.')
  })

  it('skips items that are not objects and accepts an empty list', async () => {
    await expect(invoke('startQueueAdd', [[null, 5, 'x']])).resolves.toBeTruthy()
    await expect(invoke('startQueueAdd', [[]])).resolves.toBeTruthy()
  })
})
