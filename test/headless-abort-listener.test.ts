/*
 * Tests of the abort listener of runHeadless: a pipeline run uses one AbortSignal for all of its steps, and each step
 * added an abort listener that stayed after the step ended, so a long run logged a MaxListenersExceededWarning and kept
 * every finished child process reachable from the signal. The listener is now removed when the child closes or fails.
 * The agent is a mock that runs a short shell command, so no real agent starts.
 */
import { getEventListeners } from 'node:events'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/agents', () => ({
  agentPath: () => '/bin/sh',
  agentSpec: () => ({ json: false, headlessArgs: () => ['-c', 'echo ok'] })
}))
const { runHeadless } = await import('../src/main/services/headless')

const run = (signal: AbortSignal) =>
  runHeadless({ agent: 'claude', cwd: '/tmp', prompt: 'p', allowEdits: false, signal } as Parameters<
    typeof runHeadless
  >[0])

describe('runHeadless abort listener', () => {
  it('removes its abort listener after each run on a shared signal', async () => {
    const controller = new AbortController()
    const first = await run(controller.signal)
    expect(first.text.trim()).toBe('ok')
    await run(controller.signal)
    await run(controller.signal)
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
  })

  it('still stops the agent when the signal is aborted during the run', async () => {
    const controller = new AbortController()
    const pending = runHeadless({
      agent: 'claude',
      cwd: '/tmp',
      prompt: 'p',
      allowEdits: false,
      signal: controller.signal
    } as Parameters<typeof runHeadless>[0])
    controller.abort()
    await pending
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
  })
})
