/*
 * Types for scripts/measure.mjs.
 */
export interface MeasureRun {
  firstPaintMs: number | null
  memory: { totalMB: number }
  hidden: {
    mainTimers: number
    repeatingMainTimers: number
    rendererTimers: number | null
    ipcCalls: number
    networkCalls: number
    controlRequests: number
  }
}

export function allRuns(
  runs: Array<{ hidden: Record<string, unknown> }>,
  field: string
): Array<{ key: string; count: number }>
export const BUDGETS: { firstPaintMs: number; memoryMB: number; polling: number }
export function median(values: Array<number | null | undefined>): number | null
export function pollingOf(run: MeasureRun): number
export function summarize(
  runs: MeasureRun[],
  budgets?: typeof BUDGETS
): {
  firstPaintMs: number | null
  memoryMB: number | null
  polling: number | null
  hidden: Record<keyof MeasureRun['hidden'], number | null>
  pass: { firstPaint: boolean; memory: boolean; polling: boolean }
  withinBudget: boolean
}
