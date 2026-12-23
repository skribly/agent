/*
 * Tests of installPlan and installTool, called through the IPC dispatcher: a tool id that is not a text is refused with
 * "Nieznane narzędzie." instead of "id.startsWith is not a function", and an id that names a member of Object.prototype,
 * such as "constructor", is an unknown tool, not a login step. A known tool still gives its plan.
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

describe('tool install id', () => {
  it('refuses an id that is not a text', async () => {
    await expect(invoke('installPlan', [['claude']])).rejects.toThrow('Nieznane narzędzie.')
    await expect(invoke('installPlan', [5])).rejects.toThrow('Nieznane narzędzie.')
    await expect(invoke('installPlan', [null])).rejects.toThrow('Nieznane narzędzie.')
    await expect(invoke('installTool', [{ a: 1 }])).rejects.toThrow('Nieznane narzędzie.')
    await expect(invoke('installTool', [undefined])).rejects.toThrow('Nieznane narzędzie.')
  })

  it('does not read a member of Object.prototype as a login step', async () => {
    await expect(invoke('installPlan', ['constructor'])).rejects.toThrow('Nie wiem')
    await expect(invoke('installPlan', ['toString'])).rejects.toThrow('Nie wiem')
  })

  it('still gives the plan of a known tool', async () => {
    await expect(invoke('installPlan', ['login:gh'])).resolves.toMatchObject({ interactive: true })
  })
})
