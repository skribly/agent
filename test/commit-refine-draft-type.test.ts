/*
 * Tests of commitRefine, called through the IPC dispatcher: a draft that is not a text is refused with
 * "Niepoprawna wiadomość commita." before any agent runs, instead of "draft.trim is not a function". The project
 * is a folder that is not a git repository, so a draft that passes the check fails later on git, before any agent runs.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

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
const { addProject } = await import('../src/main/services/projects')

let projectId = ''
beforeAll(async () => {
  projectId = (await addProject(fs.mkdtempSync(path.join(os.tmpdir(), 'refine-')))).id
})

registerIpc('file:///app/index.html')
const invoke = (method: string, args: unknown[]) =>
  ((globalThis as Record<string, unknown>).testInvoke as (e: unknown, m: string, a: unknown[]) => Promise<unknown>)(
    { senderFrame: { url: 'file:///app/index.html' } },
    method,
    args
  )

const message = async (args: unknown[]) => {
  try {
    await invoke('commitRefine', args)
    return ''
  } catch (e) {
    return (e as Error).message
  }
}

describe('commitRefine draft', () => {
  it('refuses a draft that is not a text', async () => {
    await expect(invoke('commitRefine', [projectId, 'claude', 5])).rejects.toThrow('Niepoprawna wiadomość commita.')
    await expect(invoke('commitRefine', [projectId, 'claude', ['x']])).rejects.toThrow('Niepoprawna wiadomość commita.')
    await expect(invoke('commitRefine', [projectId, 'claude', null])).rejects.toThrow('Niepoprawna wiadomość commita.')
  })

  it('lets a text draft and no draft through the check', async () => {
    expect(await message([projectId, 'claude', 'fix: x'])).not.toContain('Niepoprawna')
    expect(await message([projectId, 'claude', undefined])).not.toContain('Niepoprawna')
  })
})
