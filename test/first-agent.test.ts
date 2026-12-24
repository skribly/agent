/*
 * Tests which agents the First steps card offers to install or to sign in to: installs while no agent is found, the
 * sign-in of the installed ones before the first start, and nothing afterwards. Every offer has a command to run.
 */
import { describe, expect, it, vi } from 'vitest'
import { installPlan } from '../src/main/services/install'
import { agentOffers, LOGIN_AGENTS } from '../src/renderer/src/lib/first-agent'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/pty', () => ({
  createTerminal: vi.fn<(...args: unknown[]) => unknown>(),
  outputMark: vi.fn<(...args: unknown[]) => unknown>(),
  outputSince: vi.fn<(...args: unknown[]) => unknown>(),
  writeTerminal: vi.fn<(...args: unknown[]) => unknown>()
}))

const agents = (...installed: string[]) =>
  [...LOGIN_AGENTS, 'droid'].map((id) => ({ id, name: id.toUpperCase(), installed: installed.includes(id) }))

describe('agentOffers', () => {
  it('offers to install while no agent is found', () => {
    expect(agentOffers(agents(), false).map((o) => o.tool)).toEqual(['claude', 'codex', 'cursor', 'gemini'])
    expect(agentOffers(agents(), true).every((o) => !o.login)).toBe(true)
  })

  it('offers the sign-in of the installed ones before the first start', () => {
    expect(agentOffers(agents('codex', 'droid'), false)).toEqual([
      { id: 'codex', name: 'CODEX', tool: 'login:codex', login: true }
    ])
    expect(agentOffers(agents('droid'), false)).toEqual([])
  })

  it('offers nothing after the first start', () => {
    expect(agentOffers(agents('claude'), true)).toEqual([])
  })

  it('offers only what the app has a command for', () => {
    const all = [...agentOffers(agents(), false), ...agentOffers(agents(...LOGIN_AGENTS), false)]
    expect(all).toHaveLength(8)
    for (const offer of all) expect(installPlan(offer.tool).command).toBeTruthy()
  })
})
