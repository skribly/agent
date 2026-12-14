/*
 * Tests of agentGuardPreview and agentGuardApply, called through the IPC dispatcher: a draft that is not an object with a
 * list of agents is refused with "Niepoprawne ustawienia strażnika." instead of "Cannot read properties of undefined
 * (reading 'filter')". Agents that are not known guard agents are dropped before the preview is planned. Apply is called
 * only with drafts that are refused, so no agent configuration is written.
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

const bad: unknown[] = [null, undefined, 5, ['claude'], {}, { agents: 'claude' }]

describe('agent guard drafts', () => {
  it('preview refuses a draft without a list of agents', async () => {
    await Promise.all(
      bad.map((draft) =>
        expect(invoke('agentGuardPreview', [draft])).rejects.toThrow('Niepoprawne ustawienia strażnika.')
      )
    )
  })

  it('apply refuses a draft without a list of agents', async () => {
    await Promise.all(
      bad.map((draft) =>
        expect(invoke('agentGuardApply', [draft])).rejects.toThrow('Niepoprawne ustawienia strażnika.')
      )
    )
  })

  it('preview drops agents that are not guard agents', async () => {
    const preview = (await invoke('agentGuardPreview', [{ agents: [5, null, 'nobody'], groups: null }])) as {
      files: unknown[]
    }
    expect(preview.files).toEqual([])
  })
})
