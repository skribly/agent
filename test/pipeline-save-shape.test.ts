/*
 * Tests of pipelineSave, called through the IPC dispatcher: a pipeline that is not an object with a text id and a list of
 * step objects is refused with "Niepoprawny potok." before anything is written, instead of "Cannot read properties of
 * undefined (reading 'map')". A valid pipeline is still saved, and the test removes it again.
 */
import { randomUUID } from 'node:crypto'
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

describe('pipelineSave shape', () => {
  it('refuses a pipeline that is not an object with an id and a list of steps', async () => {
    const bad: unknown[] = [
      null,
      5,
      ['x'],
      { id: 'p', name: 'P', description: '' },
      { id: 'p', name: 'P', description: '', steps: 'x' },
      { id: 'p', name: 'P', description: '', steps: [null] },
      { id: 5, name: 'P', description: '', steps: [] },
      { id: ' ', name: 'P', description: '', steps: [] }
    ]
    await Promise.all(bad.map((p) => expect(invoke('pipelineSave', [p])).rejects.toThrow('Niepoprawny potok.')))
  })

  it('still saves a valid pipeline', async () => {
    const id = `test-${randomUUID()}`
    await expect(invoke('pipelineSave', [{ id, name: 'P', description: '', steps: [] }])).resolves.toMatchObject({ id })
    await invoke('pipelineRemove', [id])
  })
})
