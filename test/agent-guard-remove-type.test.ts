/*
 * Tests of agentGuardRemove, called through the IPC dispatcher: a list of agents that is given but is not a list is refused
 * with "Niepoprawna lista agentów." instead of "number 5 is not iterable". No list, as when the guard is removed from every
 * agent, and a list of agents still work.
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

describe('agentGuardRemove agents', () => {
  it('refuses a list of agents that is given but is not a list', async () => {
    await expect(invoke('agentGuardRemove', [5])).rejects.toThrow('Niepoprawna lista agentów.')
    await expect(invoke('agentGuardRemove', [{ a: 1 }])).rejects.toThrow('Niepoprawna lista agentów.')
    await expect(invoke('agentGuardRemove', ['claude'])).rejects.toThrow('Niepoprawna lista agentów.')
  })

  it('still removes the guard without a list and with a list', async () => {
    await expect(invoke('agentGuardRemove', [])).resolves.toBeTruthy()
    await expect(invoke('agentGuardRemove', [[]])).resolves.toBeTruthy()
  })
})
