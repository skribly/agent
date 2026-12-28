/*
 * Tests of commitRefine, called through the IPC dispatcher: a draft that is not a text is refused with
 * "Niepoprawna wiadomość commita." before any agent runs, instead of "draft.trim is not a function". The run of
 * the agent is replaced, so the test never starts a coding agent that is installed on the machine.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Headless from '../src/main/services/headless'

const { runHeadless } = vi.hoisted(() => ({ runHeadless: vi.fn<typeof Headless.runHeadless>() }))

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
vi.mock('../src/main/services/headless', async (actual) => ({
  ...(await actual<typeof Headless>()),
  runHeadless
}))
const { registerIpc } = await import('../src/main/ipc')
const { addProject } = await import('../src/main/services/projects')

let projectId = ''
beforeAll(async () => {
  projectId = (await addProject(fs.mkdtempSync(path.join(os.tmpdir(), 'refine-')))).id
})

beforeEach(() => {
  runHeadless.mockReset()
  runHeadless.mockResolvedValue({ text: 'fix: y', code: 0 })
})

registerIpc('file:///app/index.html')
const invoke = (method: string, args: unknown[]) =>
  ((globalThis as Record<string, unknown>).testInvoke as (e: unknown, m: string, a: unknown[]) => Promise<unknown>)(
    { senderFrame: { url: 'file:///app/index.html' } },
    method,
    args
  )

describe('commitRefine draft', () => {
  it('refuses a draft that is not a text', async () => {
    await expect(invoke('commitRefine', [projectId, 'claude', 5])).rejects.toThrow('Niepoprawna wiadomość commita.')
    await expect(invoke('commitRefine', [projectId, 'claude', ['x']])).rejects.toThrow('Niepoprawna wiadomość commita.')
    await expect(invoke('commitRefine', [projectId, 'claude', null])).rejects.toThrow('Niepoprawna wiadomość commita.')
    expect(runHeadless).not.toHaveBeenCalled()
  })

  it('hands a text draft to the agent and starts without one', async () => {
    await expect(invoke('commitRefine', [projectId, 'claude', 'fix: x'])).resolves.toBe('fix: y')
    expect(runHeadless.mock.calls[0][0]).toMatchObject({ agent: 'claude', allowEdits: false })
    expect(runHeadless.mock.calls[0][0].prompt).toContain('fix: x')
    await expect(invoke('commitRefine', [projectId, 'claude', undefined])).resolves.toBe('fix: y')
    expect(runHeadless).toHaveBeenCalledTimes(2)
  })
})
