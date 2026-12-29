/*
 * Tests the error of runHeadless when the working folder is gone: the system reports the agent's program as missing,
 * the person is told about the folder. A missing program in a folder that exists keeps its own error.
 */
import { describe, expect, it, vi } from 'vitest'

let program = '/bin/sh'
vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/agents', () => ({
  agentPath: () => program,
  agentSpec: () => ({ json: false, headlessArgs: () => ['-c', 'echo ok'] })
}))
const { runHeadless } = await import('../src/main/services/headless')

const run = (cwd: string) =>
  runHeadless({ agent: 'claude', cwd, prompt: 'p', allowEdits: false } as Parameters<typeof runHeadless>[0])

describe('runHeadless without its folder', () => {
  it('names the folder that is gone', async () => {
    await expect(run('/tmp/skribly-no-such-folder')).rejects.toThrow(/już nie istnieje: \/tmp\/skribly-no-such-folder$/)
  })

  it('keeps the error of a missing program', async () => {
    program = '/no/such/agent'
    await expect(run('/tmp')).rejects.toThrow('/no/such/agent')
  })
})
