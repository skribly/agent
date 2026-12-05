/*
 * Tests of the light-app budget measurement: the medians and the budget verdict of scripts/measure.mjs, and that the
 * in-app part (src/main/services/measure.ts) changes nothing at all when the app is not started with --measure.
 */
import { describe, expect, it, vi } from 'vitest'
import { allRuns, BUDGETS, median, pollingOf, summarize, type MeasureRun } from '../scripts/measure.mjs'

vi.mock('electron', async () => {
  const stub = await import('./helpers/electron')
  return { ...stub, default: stub.default }
})

const hidden = (over: Partial<MeasureRun['hidden']> = {}) => ({
  mainTimers: 0,
  repeatingMainTimers: 0,
  rendererTimers: 0,
  ipcCalls: 0,
  networkCalls: 0,
  controlRequests: 0,
  ...over
})
const run = (firstPaintMs: number | null, totalMB: number, over: Partial<MeasureRun['hidden']> = {}): MeasureRun => ({
  firstPaintMs,
  memory: { totalMB },
  hidden: hidden(over)
})

describe('median', () => {
  it('takes the middle value, the mean of the two middle values, and skips missing ones', () => {
    expect(median([5, 1, 3])).toBe(3)
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(median([null, 7, undefined, Number.NaN])).toBe(7)
    expect(median([])).toBeNull()
  })
})

describe('allRuns', () => {
  it('sums a site list over all runs, largest first, so a source seen only in an early run is still named', () => {
    const runs = [
      { hidden: { timerSites: [{ key: 'docker.ts', count: 2 }] } },
      { hidden: { timerSites: [] } },
      {
        hidden: {
          timerSites: [
            { key: 'docker.ts', count: 1 },
            { key: 'tour', count: 4 }
          ]
        }
      },
      { hidden: {} }
    ]
    expect(allRuns(runs, 'timerSites')).toEqual([
      { key: 'tour', count: 4 },
      { key: 'docker.ts', count: 3 }
    ])
  })
})

describe('summarize', () => {
  it('passes when every median is within budget', () => {
    const summary = summarize([run(900, 200), run(1200, 210), run(1100, 190)])
    expect(summary).toMatchObject({ firstPaintMs: 1100, memoryMB: 200, polling: 0, withinBudget: true })
  })

  it('fails each budget on its own', () => {
    expect(summarize([run(2500, 100)]).pass).toEqual({ firstPaint: false, memory: true, polling: true })
    expect(summarize([run(500, 350)]).pass).toEqual({ firstPaint: true, memory: false, polling: true })
    expect(summarize([run(500, 100, { networkCalls: 1 })]).pass).toEqual({
      firstPaint: true,
      memory: true,
      polling: false
    })
    expect(summarize([run(null, 100)]).withinBudget).toBe(false)
  })

  it('counts repeating main timers, renderer timers, IPC, network and control requests as polling', () => {
    const counts = { repeatingMainTimers: 1, rendererTimers: 2, ipcCalls: 3, networkCalls: 4, controlRequests: 5 }
    expect(pollingOf(run(1, 1, counts))).toBe(15)
    expect(pollingOf(run(1, 1, { mainTimers: 9 }))).toBe(0)
    expect(summarize([run(1, 1, counts)], BUDGETS).hidden).toMatchObject(counts)
  })
})

describe('measure.ts without --measure', () => {
  it('wraps no timer and does nothing', async () => {
    const before = { setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval }
    const measure = await import('../src/main/services/measure')
    expect(process.argv).not.toContain(measure.MEASURE_FLAG)
    expect(measure.measuring).toBe(false)
    expect(globalThis.setTimeout).toBe(before.setTimeout)
    expect(globalThis.setInterval).toBe(before.setInterval)
  })
})
