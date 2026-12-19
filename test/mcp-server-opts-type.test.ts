/*
 * Tests of the MCP handlers that take a server (mcpToggle, mcpPlan, mcpTest, mcpCopyPreview, mcpCopyApply, mcpRemove),
 * called through the IPC dispatcher: options that are not an object with a server that has a name, an agent and a file
 * are refused with "Niepoprawny serwer MCP." before any configuration file is read or written, instead of errors such as
 * "Cannot read properties of undefined (reading 'agent')".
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

const handlers = ['mcpToggle', 'mcpPlan', 'mcpTest', 'mcpCopyPreview', 'mcpCopyApply', 'mcpRemove']
const bad: unknown[] = [null, undefined, 5, ['x'], {}, { server: null }, { server: 'srv' }, { server: { name: 1 } }]

describe('MCP server options', () => {
  for (const method of handlers)
    it(`${method} refuses options without a valid server`, async () => {
      await Promise.all(bad.map((opts) => expect(invoke(method, [opts])).rejects.toThrow('Niepoprawny serwer MCP.')))
    })

  it('lets a server with a name, an agent and a file through the check', async () => {
    const server = {
      name: 'x',
      agent: 'claude',
      scope: 'user',
      enabled: false,
      transport: 'stdio',
      target: '',
      file: '/nonexistent/x.json'
    }
    const plan = await invoke('mcpPlan', [{ server }]).catch((e: Error) => e)
    expect(plan instanceof Error ? plan.message : '').not.toContain('Niepoprawny serwer MCP.')
  })
})
