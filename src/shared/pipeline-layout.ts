/*
 * Pure layout logic for the pipeline canvas ("Potoki"), shared by the main process and the renderer.
 * The computed layout puts stages in columns and the steps of a stage in rows; a saved layout (step id to
 * x, y, width, height) overrides it per step. Moving or resizing a step only changes where it is drawn,
 * never its stage or the run order. No DOM, Electron or Node imports: this file compiles into both processes.
 */
import { parsePoolName } from './concurrency-pools'
import type { Pipeline, PipelineNodeLayout, PipelineStep } from './types'
import { parseQuestion } from './pipeline-questions'

export type Layout = Record<string, PipelineNodeLayout>
export type Rect = { x: number; y: number; width: number; height: number }

export const GRID = 22
export const MIN_WIDTH = 230
export const MIN_HEIGHT = 110
export const DEFAULT_WIDTH = 240
export const DEFAULT_HEIGHT = 130

const COLUMN = 290
const ROW = 150

export const snap = (value: number, step = GRID): number => Math.round(value / step) * step || 0

export function snapRect(rect: Rect, step = GRID): Rect {
  const up = (v: number): number => Math.ceil(v / step) * step
  return {
    x: snap(rect.x, step),
    y: snap(rect.y, step),
    width: Math.max(up(MIN_WIDTH), snap(rect.width, step)),
    height: Math.max(up(MIN_HEIGHT), snap(rect.height, step))
  }
}

export function computeLayout(steps: PipelineStep[]): Layout {
  const stages = [...new Set(steps.map((s) => s.stage))].toSorted((a, b) => a - b)
  const out: Layout = {}
  stages.forEach((stage, col) => {
    const inStage = steps.filter((s) => s.stage === stage)
    inStage.forEach((step, row) => {
      out[step.id] = { x: col * COLUMN, y: row * ROW - ((inStage.length - 1) * ROW) / 2 }
    })
  })
  return out
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function sanitizeLayout(raw: unknown): Layout | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Layout = {}
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue
    const v = value as Record<string, unknown>
    if (!finite(v.x) || !finite(v.y)) continue
    const entry: PipelineNodeLayout = { x: v.x, y: v.y }
    if (finite(v.width) && v.width > 0) entry.width = v.width
    if (finite(v.height) && v.height > 0) entry.height = v.height
    out[id] = entry
  }
  return Object.keys(out).length ? out : undefined
}

export function pruneLayout(layout: Layout | undefined, steps: PipelineStep[]): Layout | undefined {
  if (!layout) return undefined
  const ids = new Set(steps.map((s) => s.id))
  const out: Layout = {}
  for (const [id, entry] of Object.entries(layout)) if (ids.has(id)) out[id] = entry
  return Object.keys(out).length ? out : undefined
}

export function mergeLayout(computed: Layout, saved: Layout | undefined): Layout {
  const out: Layout = {}
  for (const [id, entry] of Object.entries(computed)) out[id] = saved?.[id] ? { ...entry, ...saved[id] } : { ...entry }
  return out
}

export const layoutOf = (p: Pipeline): Layout => mergeLayout(computeLayout(p.steps), p.layout)

export function setStepRect(layout: Layout | undefined, id: string, rect: Rect, step = GRID): Layout {
  const r = snapRect(rect, step)
  return { ...layout, [id]: { x: r.x, y: r.y, width: r.width, height: r.height } }
}

export function setStepPosition(layout: Layout | undefined, id: string, x: number, y: number, step = GRID): Layout {
  return { ...layout, [id]: { ...layout?.[id], x: snap(x, step), y: snap(y, step) } }
}

export function resetLayout(p: Pipeline): Pipeline {
  const { layout: _dropped, ...rest } = p
  return rest
}

export function discardPendingSave<T>(pending: Map<string, T>, id: string): boolean {
  return pending.delete(id)
}

export type ArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
export const isArrowKey = (key: string): key is ArrowKey =>
  key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown'

export function nudge(rect: Rect, key: ArrowKey, shift: boolean, step = GRID): Rect {
  const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0
  const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0
  return shift
    ? snapRect({ ...rect, width: rect.width + dx, height: rect.height + dy }, step)
    : snapRect({ ...rect, x: rect.x + dx, y: rect.y + dy }, step)
}

function withQuestion(step: PipelineStep): PipelineStep {
  const next: PipelineStep = Object.assign({}, step)
  const question = parseQuestion({ ...step.question, prompt: step.question?.prompt || step.prompt })
  if (question) next.question = question
  else delete next.question
  return next
}

function withPool<T extends { pool?: string }>(value: T): T {
  const next = Object.assign({}, value)
  const pool = parsePoolName(value.pool)
  if (pool) next.pool = pool
  else delete next.pool
  return next
}

export function normalizePipeline(p: Pipeline): Pipeline {
  const layout = sanitizeLayout(p.layout)
  const { layout: _old, ...rest } = p
  const steps = p.steps.map((step) => withPool(withQuestion(step)))
  const clean = Object.assign({}, rest, { steps })
  return withPool(layout ? Object.assign({}, clean, { layout }) : clean)
}

export function upsertPipeline(list: Pipeline[], p: Pipeline): Pipeline[] {
  return list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p]
}
