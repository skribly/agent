/*
 * Tests of a headless agent run in an app that quits: the agent's process ends, and the run neither settles nor reports
 * an end, so a pipeline step with half an answer is not saved as done; a run asked for after that starts nothing. The
 * agent is a mock that prints a line and then waits, so no real agent starts.
 */
import { describe, expect, it, vi } from 'vitest'
import type { ChatEvent } from '@shared/types'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/agents', () => ({
  agentPath: () => process.execPath,
  agentSpec: () => ({
    json: false,
    headlessArgs: () => ['-e', 'console.log(process.pid); setInterval(() => {}, 1000)']
  })
}))
const { endChildren } = await import('../src/main/children')
const { headlessRuns, runHeadless } = await import('../src/main/services/headless')

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function run(): { events: ChatEvent[]; settled: () => boolean } {
  const events: ChatEvent[] = []
  let settled = false
  const finished = runHeadless({
    agent: 'claude',
    cwd: process.cwd(),
    prompt: 'p',
    allowEdits: false,
    onEvent: (event) => events.push(event)
  } as Parameters<typeof runHeadless>[0])
  void finished.finally(() => (settled = true)).catch(() => undefined)
  return { events, settled: () => settled }
}

describe('a headless run in an app that quits', () => {
  it('ends the agent without a result, and starts no other', async () => {
    const first = run()
    await vi.waitFor(() => expect(first.events).toHaveLength(1), { timeout: 10_000 })
    const pid = Number((first.events[0] as { text: string }).text)
    endChildren()
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 10_000 })
    await vi.waitFor(() => expect(headlessRuns('claude')).toBe(0), { timeout: 10_000 })
    const second = run()
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(headlessRuns('claude')).toBe(0)
    expect(first.settled()).toBe(false)
    expect(first.events.map((event) => event.t)).toEqual(['text'])
    expect(second.settled()).toBe(false)
    expect(second.events).toEqual([])
  })
})
