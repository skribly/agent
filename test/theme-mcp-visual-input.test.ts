/*
 * Tests of four handlers that take an object, called through the IPC dispatcher: visualCheck refuses input without a list
 * of texts as the pages, widths that are not a list, and more than ten widths; visualShot gives nothing for options that
 * are not valid; mcpAdd refuses options without a server object and a list of agents with "Niepoprawne dane serwera MCP.",
 * and a server name that is not a text; marketInstallTheme refuses an extension without a text download address with the
 * message of a foreign address. None of these reaches a window, the network or a config file.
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

describe('visualCheck input', () => {
  it('refuses input that is not valid', async () => {
    const pages = 'Podaj od 1 do 20 adresów stron.'
    await expect(invoke('visualCheck', [null])).rejects.toThrow(pages)
    await expect(invoke('visualCheck', [5])).rejects.toThrow(pages)
    await expect(invoke('visualCheck', [{ projectId: 'p' }])).rejects.toThrow(pages)
    await expect(invoke('visualCheck', [{ projectId: 'p', urls: 'https://a.test' }])).rejects.toThrow(pages)
    await expect(invoke('visualCheck', [{ projectId: 'p', urls: [5] }])).rejects.toThrow(pages)
  })

  it('refuses widths that are not a list, and too many', async () => {
    const urls = ['https://a.test']
    await expect(invoke('visualCheck', [{ projectId: 'p', urls, widths: 400 }])).rejects.toThrow('Szerokość musi być')
    const many = Array.from({ length: 11 }, (_, i) => 400 + i)
    await expect(invoke('visualCheck', [{ projectId: 'p', urls, widths: many }])).rejects.toThrow(
      'Podaj najwyżej 10 szerokości.'
    )
  })
})

describe('visualShot options', () => {
  it('gives nothing for options that are not valid', async () => {
    await expect(invoke('visualShot', [null])).resolves.toBeUndefined()
    await expect(invoke('visualShot', [5])).resolves.toBeUndefined()
    await expect(
      invoke('visualShot', [{ projectId: 'p', url: 'x', width: 400, kind: 'baseline' }])
    ).resolves.toBeUndefined()
    await expect(
      invoke('visualShot', [{ projectId: 'p', url: 'https://a.test', width: 'x', kind: 'baseline' }])
    ).resolves.toBeUndefined()
  })
})

describe('mcpAdd options', () => {
  it('refuses options that are not valid', async () => {
    const message = 'Niepoprawne dane serwera MCP.'
    await expect(invoke('mcpAdd', [null])).rejects.toThrow(message)
    await expect(invoke('mcpAdd', [5])).rejects.toThrow(message)
    await expect(invoke('mcpAdd', [{ agents: ['codex'], scope: 'user' }])).rejects.toThrow(message)
    await expect(invoke('mcpAdd', [{ agents: 'codex', scope: 'user', spec: { name: 'x' } }])).rejects.toThrow(message)
    await expect(invoke('mcpAdd', [{ agents: [5], scope: 'user', spec: { name: 'x' } }])).rejects.toThrow(message)
  })

  it('refuses a server name that is not a text', async () => {
    await expect(
      invoke('mcpAdd', [{ agents: ['codex'], scope: 'user', spec: { name: 5, transport: 'stdio', command: 'x' } }])
    ).rejects.toThrow('Nazwa serwera')
  })
})

describe('marketInstallTheme extension', () => {
  it('refuses an extension without a text download address', async () => {
    const message = 'Pobieranie tylko z open-vsx.org.'
    await expect(invoke('marketInstallTheme', [null])).rejects.toThrow(message)
    await expect(invoke('marketInstallTheme', [5])).rejects.toThrow(message)
    await expect(invoke('marketInstallTheme', [{ id: 'a.b' }])).rejects.toThrow(message)
    await expect(invoke('marketInstallTheme', [{ id: 5, download: 'https://open-vsx.org/x' }])).rejects.toThrow(message)
    await expect(invoke('marketInstallTheme', [{ id: 'a.b', download: 'https://example.test/x' }])).rejects.toThrow(
      message
    )
  })
})
