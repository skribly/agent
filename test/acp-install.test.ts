/*
 * Tests the install of an ACP Registry agent from Settings (W3-A-T16): the install plan is built in the main process
 * from the registry entry alone (the renderer sends only acp:<id>), uses npm install -g or uv tool install on the
 * validated package, and refuses an agent whose distribution is a binary archive or that the registry does not list,
 * so no text from the interface ever becomes a command.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type * as RegistryModule from '../src/main/services/acp/registry'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/services/pty', () => ({
  createTerminal: vi.fn<() => void>(),
  outputMark: vi.fn<() => void>(),
  outputSince: vi.fn<() => void>(),
  writeTerminal: vi.fn<() => void>()
}))
vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/acp/registry', async (importActual) => {
  const actual = await importActual<typeof RegistryModule>()
  const raw = JSON.parse(
    readFileSync(path.resolve(process.cwd(), 'test/fixtures/acp-registry-2026-12-12.json'), 'utf8')
  ) as unknown
  return { ...actual, acpRegistryAgents: async () => actual.parseAcpRegistry(raw) }
})

import { acpInstallPlan, installTool } from '../src/main/services/install'
import { createTerminal, writeTerminal } from '../src/main/services/pty'

afterEach(() => vi.clearAllMocks())

describe('installing an ACP Registry agent', () => {
  it('plans npm install -g for an npx agent and uv tool install for a uvx agent', async () => {
    const gemini = await acpInstallPlan('acp:gemini')
    expect(gemini).toMatchObject({
      id: 'acp:gemini',
      name: 'Gemini CLI',
      command: 'npm install -g @google/gemini-cli@0.73.0',
      requires: 'node',
      interactive: false,
      url: 'https://github.com/google-gemini/gemini-cli'
    })
    const fast = await acpInstallPlan('acp:fast-agent')
    expect(fast.command).toBe('uv tool install fast-agent-acp==0.10.66')
    expect(fast.requires).toBeUndefined()
  })

  it('refuses a binary distribution and an agent the registry does not list', async () => {
    await expect(acpInstallPlan('acp:goose')).rejects.toThrow(/zainstalować|Nie wiem/)
    await expect(acpInstallPlan('acp:nope; rm -rf ~')).rejects.toThrow(/zainstalować|Nie wiem/)
    await expect(installTool('acp:goose')).rejects.toThrow(/zainstalować|Nie wiem/)
    expect(createTerminal).not.toHaveBeenCalled()
  })

  it('starts nothing until installTool is called, and then types only the planned command', async () => {
    vi.mocked(createTerminal).mockResolvedValue({ id: 't1' } as Awaited<ReturnType<typeof createTerminal>>)
    vi.useFakeTimers()
    try {
      await acpInstallPlan('acp:gemini')
      expect(createTerminal).not.toHaveBeenCalled()
      const start = await installTool('acp:fast-agent')
      expect(start).toMatchObject({ kind: 'terminal', terminalId: 't1' })
      await vi.advanceTimersByTimeAsync(700)
      expect(vi.mocked(writeTerminal).mock.calls[0]?.[1]).toMatch(/^uv tool install fast-agent-acp==0\.10\.66; echo /)
    } finally {
      vi.useRealTimers()
    }
  })
})
