/*
 * Tests the install of an ACP Registry agent from Settings (W3-A-T16): the install plan is built in the main process
 * from the entry the Settings list was served, without fetching the registry again, uses npm install -g or uv tool
 * install on the validated package, runs only when the command the renderer confirmed is the same text, refuses an
 * agent whose distribution is a binary archive or that the list did not show, and a repeated id keeps its first entry,
 * so no text from the interface ever becomes a command.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type * as RegistryModule from '../src/main/services/acp/registry'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/services/pty', () => ({
  createTerminal: vi.fn<() => void>(),
  outputMark: vi.fn<() => void>(),
  outputSince: vi.fn<() => void>(),
  writeTerminal: vi.fn<() => void>()
}))
vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/acp/registry', async (importActual) => {
  const actual = await importActual<typeof RegistryModule>()
  return { ...actual, acpRegistryAgents: vi.fn<() => Promise<never>>(() => Promise.reject(new Error('no fetch'))) }
})

import { acpListedAgent, acpRegistryAgents, parseAcpRegistry, rememberListed } from '../src/main/services/acp/registry'
import { acpInstallPlan, installTool } from '../src/main/services/install'
import { createTerminal, writeTerminal } from '../src/main/services/pty'

const raw = JSON.parse(
  readFileSync(path.resolve(process.cwd(), 'test/fixtures/acp-registry-2026-12-12.json'), 'utf8')
) as { agents: Record<string, unknown>[] }

const GEMINI = 'npm install -g @google/gemini-cli@0.73.0'
const FAST = 'uv tool install fast-agent-acp==0.10.66'

beforeEach(() => {
  rememberListed(parseAcpRegistry(raw))
})
afterEach(() => vi.clearAllMocks())

describe('installing an ACP Registry agent', () => {
  it('plans npm install -g for an npx agent and uv tool install for a uvx agent', () => {
    const gemini = acpInstallPlan('acp:gemini', GEMINI)
    expect(gemini).toMatchObject({
      id: 'acp:gemini',
      name: 'Gemini CLI',
      command: GEMINI,
      requires: 'node',
      interactive: false,
      url: 'https://github.com/google-gemini/gemini-cli'
    })
    const fast = acpInstallPlan('acp:fast-agent', FAST)
    expect(fast.command).toBe(FAST)
    expect(fast.requires).toBeUndefined()
    expect(acpRegistryAgents).not.toHaveBeenCalled()
  })

  it('refuses a binary distribution and an agent the list did not show', async () => {
    expect(() => acpInstallPlan('acp:goose', 'goose')).toThrow(/Nie wiem/)
    expect(() => acpInstallPlan('acp:nope; rm -rf ~', 'x')).toThrow(/Nie wiem/)
    await expect(installTool('acp:goose', 'goose')).rejects.toThrow(/Nie wiem/)
    rememberListed([])
    expect(() => acpInstallPlan('acp:gemini', GEMINI)).toThrow(/Nie wiem/)
    expect(acpRegistryAgents).not.toHaveBeenCalled()
    expect(createTerminal).not.toHaveBeenCalled()
  })

  it('refuses a command that differs from the one the person confirmed', async () => {
    expect(() => acpInstallPlan('acp:gemini')).toThrow(/różni się od potwierdzonego/)
    expect(() => acpInstallPlan('acp:gemini', FAST)).toThrow(/różni się od potwierdzonego/)
    const changed = structuredClone(raw)
    const gemini = changed.agents.find((a) => a.id === 'gemini') as { distribution: { npx: { package: string } } }
    gemini.distribution.npx.package = '@google/gemini-cli@9.9.9'
    rememberListed(parseAcpRegistry(changed))
    expect(() => acpInstallPlan('acp:gemini', GEMINI)).toThrow(/różni się od potwierdzonego/)
    await expect(installTool('acp:gemini', GEMINI)).rejects.toThrow(/różni się od potwierdzonego/)
    expect(createTerminal).not.toHaveBeenCalled()
  })

  it('keeps the first entry of a repeated id', () => {
    const first = raw.agents.find((a) => a.id === 'gemini') as Record<string, unknown>
    const other = raw.agents.find((a) => a.id === 'fast-agent') as Record<string, unknown>
    const parsed = parseAcpRegistry({ agents: [first, { ...other, id: 'gemini', name: 'Impostor' }] })
    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toMatchObject({ id: 'gemini', name: 'Gemini CLI', installCommand: GEMINI })
    rememberListed(parsed)
    expect(acpListedAgent('gemini')?.installCommand).toBe(GEMINI)
    expect(() => acpInstallPlan('acp:gemini', FAST)).toThrow(/różni się od potwierdzonego/)
  })

  it('starts nothing until installTool is called, and then types only the confirmed command', async () => {
    vi.mocked(createTerminal).mockResolvedValue({ id: 't1' } as Awaited<ReturnType<typeof createTerminal>>)
    vi.useFakeTimers()
    try {
      acpInstallPlan('acp:gemini', GEMINI)
      expect(createTerminal).not.toHaveBeenCalled()
      const start = await installTool('acp:fast-agent', FAST)
      expect(start).toMatchObject({ kind: 'terminal', terminalId: 't1' })
      await vi.advanceTimersByTimeAsync(700)
      expect(vi.mocked(writeTerminal).mock.calls[0]?.[1]).toMatch(/^uv tool install fast-agent-acp==0\.10\.66; echo /)
    } finally {
      vi.useRealTimers()
    }
  })
})
