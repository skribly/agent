/*
 * Tests of the cost summary of the main process with the usage reader faked: a summary asked for while a scan for
 * other prices is still running is priced with the prices in force when it was asked for, and the same call during
 * a scan for the same prices shares that scan.
 */
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_COST } from '../src/shared/cost'
import { localDay } from '../src/shared/usage'

let settings = { cost: { ...DEFAULT_COST, copilotRequest: 0.04 }, notifications: false, quiet: { sound: false } }
vi.mock('electron', () => ({ Notification: { isSupported: () => false } }))
vi.mock('../src/main/bus', () => ({ emit: () => undefined }))
vi.mock('../src/main/store', () => ({
  readJson: (_name: string, fallback: unknown) => fallback,
  writeJson: () => undefined
}))
vi.mock('../src/main/services/network', () => ({ netFetch: vi.fn<() => Promise<Response>>() }))
vi.mock('../src/main/services/settings', () => ({ getSettings: () => settings, setSettings: () => settings }))
vi.mock('../src/main/services/ui-language', () => ({ mt: (text: string) => text, uiLanguage: () => 'en' }))
const gates: Array<() => void> = []
const scan = vi.fn<() => Promise<unknown>>(
  () =>
    new Promise((resolve) => {
      gates.push(() =>
        resolve({
          days: [
            {
              date: localDay(Date.now()),
              rows: [{ agent: 'copilot', model: 'gpt', premium: 10, input: 0, output: 0, cacheWrite: 0, cacheRead: 0 }]
            }
          ]
        })
      )
    })
)
vi.mock('../src/main/services/usage', () => ({
  UsageIndex: class {
    scan = scan
    release(): void {}
  }
}))

const { costSummary } = await import('../src/main/services/cost')

const open = async (): Promise<void> => {
  await vi.waitFor(() => expect(gates.length).toBeGreaterThan(0))
  gates.shift()?.()
}

describe('the cost summary', () => {
  it('prices a call made during a scan for other prices with its own prices', async () => {
    const before = costSummary()
    const shared = costSummary()
    settings = { ...settings, cost: { ...settings.cost, copilotRequest: 0.1 } }
    const after = costSummary()
    await open()
    expect((await before).total.today.total).toBeCloseTo(0.4)
    expect((await shared).total.today.total).toBeCloseTo(0.4)
    await open()
    expect((await after).total.today.total).toBeCloseTo(1)
    expect(scan).toHaveBeenCalledTimes(2)
  })
})
