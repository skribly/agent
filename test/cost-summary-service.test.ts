/*
 * Tests of the cost summary of the main process with the usage reader faked: a summary asked for while a scan for
 * other prices is still running is priced with the prices in force when it was asked for, and the same call during
 * a scan for the same prices shares that scan. A summary reads only the agents whose history the person allowed, is
 * read again after a new answer and after midnight. The use of today is that of the asked day alone, and a day
 * without use gives nothing rather than a zero.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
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
const scan = vi.fn<(opts: unknown) => Promise<unknown>>(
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
let consent: Record<string, boolean> = { claude: true, codex: true, copilot: true }
vi.mock('../src/main/services/history-consent', () => ({ getHistoryConsent: () => consent }))
const usageReport = vi.fn<(prices: unknown, roots: unknown) => Promise<unknown>>()
vi.mock('../src/main/services/usage', () => ({
  usageReport,
  UsageIndex: class {
    scan = scan
    release(): void {}
  }
}))

const { costSummary, dayUse } = await import('../src/main/services/cost')

const open = async (): Promise<void> => {
  await vi.waitFor(() => expect(gates.length).toBeGreaterThan(0))
  gates.shift()?.()
}

afterEach(() => scan.mockClear())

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

  it('reads only the agents the person allowed, and again after a new answer or midnight', async () => {
    const now = Date.now()
    consent = { claude: true, codex: false }
    const some = costSummary(now)
    await open()
    await some
    expect(scan).toHaveBeenLastCalledWith(
      expect.objectContaining({ claudeRoots: undefined, codexRoots: [], copilotRoots: [] })
    )
    await costSummary(now)
    expect(scan).toHaveBeenCalledTimes(1)
    consent = {}
    const none = costSummary(now)
    await open()
    await none
    expect(scan).toHaveBeenLastCalledWith(
      expect.objectContaining({ claudeRoots: [], codexRoots: [], copilotRoots: [] })
    )
    const tomorrow = costSummary(now + 24 * 3_600_000)
    await open()
    expect((await tomorrow).total.today.total).toBe(0)
    expect(scan).toHaveBeenCalledTimes(3)
  })
})

describe('the use of today', () => {
  const row = { agent: 'claude', model: 'claude-opus-5-5', input: 1_000_000, output: 0, cacheWrite: 0, cacheRead: 5 }
  const today = localDay(Date.now())

  it('adds up the rows of the asked day alone, with the consent of the person', async () => {
    consent = { claude: true }
    usageReport.mockResolvedValue({
      timeZone: undefined,
      days: [
        { date: '2020-01-01', rows: [{ ...row, input: 9_000_000 }] },
        { date: today, rows: [row, { ...row, model: 'nobody-knows', input: 10, cacheRead: 0 }] }
      ]
    })
    const use = await dayUse()
    expect(use?.tokens).toBe(1_000_010)
    expect(use?.usd).toBeCloseTo(4)
    expect(use?.unpriced).toBe(10)
    expect(usageReport.mock.lastCall?.[1]).toEqual({ claudeRoots: undefined, codexRoots: [], copilotRoots: [] })
  })

  it('gives nothing for a day without use', async () => {
    usageReport.mockResolvedValue({ days: [{ date: today, rows: [] }] })
    expect(await dayUse()).toBeUndefined()
    usageReport.mockResolvedValue({ days: [] })
    expect(await dayUse()).toBeUndefined()
  })
})
