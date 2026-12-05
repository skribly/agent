/*
 * Tests for the pure pipeline layout logic: computed layout, merge of saved and computed layout, snapping,
 * keyboard nudging, reset, and loading pipeline files that have no layout or a damaged one.
 */
import { describe, expect, it } from 'vitest'
import {
  GRID,
  discardPendingSave,
  MIN_HEIGHT,
  MIN_WIDTH,
  computeLayout,
  layoutOf,
  mergeLayout,
  normalizePipeline,
  nudge,
  pruneLayout,
  resetLayout,
  sanitizeLayout,
  setStepPosition,
  setStepRect,
  snap,
  snapRect,
  upsertPipeline
} from '@shared/pipeline-layout'
import type { Pipeline, PipelineStep } from '@shared/types'

const step = (id: string, stage: number): PipelineStep => ({
  id,
  agent: 'claude',
  role: id,
  prompt: '',
  stage,
  allowEdits: false
})
const pipeline = (extra: Partial<Pipeline> = {}): Pipeline => ({
  id: 'p',
  name: 'P',
  description: '',
  steps: [step('a', 1), step('b', 2), step('c', 2)],
  ...extra
})

describe('computeLayout', () => {
  it('puts stages in columns and centres the rows of a stage', () => {
    expect(computeLayout(pipeline().steps)).toEqual({ a: { x: 0, y: 0 }, b: { x: 290, y: -75 }, c: { x: 290, y: 75 } })
  })
  it('orders columns by stage number, not by step order', () => {
    const l = computeLayout([step('late', 5), step('early', 1)])
    expect(l.early.x).toBe(0)
    expect(l.late.x).toBe(290)
  })
})

describe('snap', () => {
  it('rounds to the grid step', () => {
    expect(snap(10)).toBe(0)
    expect(snap(12)).toBe(GRID)
    expect(snap(-30)).toBe(-GRID)
    expect(snap(25, 10)).toBe(30)
  })
  it('snaps a rectangle and keeps the minimum size on the grid', () => {
    const r = snapRect({ x: 101, y: -49, width: 10, height: 10 })
    expect(Math.abs(r.x % GRID)).toBe(0)
    expect(Math.abs(r.y % GRID)).toBe(0)
    expect(r.width).toBeGreaterThanOrEqual(MIN_WIDTH)
    expect(r.height).toBeGreaterThanOrEqual(MIN_HEIGHT)
    expect(r.width % GRID).toBe(0)
    expect(r.height % GRID).toBe(0)
  })
})

describe('mergeLayout', () => {
  const computed = computeLayout(pipeline().steps)
  it('keeps the computed place for a step without a saved one', () => {
    expect(mergeLayout(computed, undefined)).toEqual(computed)
    expect(mergeLayout(computed, { a: { x: 44, y: 22, width: 300, height: 132 } })).toEqual({
      ...computed,
      a: { x: 44, y: 22, width: 300, height: 132 }
    })
  })
  it('ignores saved entries of steps that do not exist', () => {
    expect(Object.keys(mergeLayout(computed, { gone: { x: 1, y: 1 } })).toSorted()).toEqual(['a', 'b', 'c'])
  })
  it('gives a step added after the layout was saved its computed place', () => {
    const p = pipeline({ layout: { a: { x: 22, y: 22 } } })
    p.steps.push(step('d', 3))
    const l = layoutOf(p)
    expect(l.a).toEqual({ x: 22, y: 22 })
    expect(l.d).toEqual(computeLayout(p.steps).d)
  })
  it('does not change the stage or the order of the steps', () => {
    const p = pipeline({ layout: { b: { x: 0, y: 0 } } })
    const stages = p.steps.map((s) => [s.id, s.stage])
    layoutOf(p)
    expect(p.steps.map((s) => [s.id, s.stage])).toEqual(stages)
  })
})

describe('setStepPosition and setStepRect', () => {
  it('stores a snapped position and keeps a saved size', () => {
    const l = setStepPosition({ a: { x: 0, y: 0, width: 264, height: 132 } }, 'a', 47, -13)
    expect(l.a).toEqual({ x: 44, y: -22, width: 264, height: 132 })
  })
  it('does not add a size to a step that had none', () => {
    expect(setStepPosition(undefined, 'a', 44, 44)).toEqual({ a: { x: 44, y: 44 } })
  })
  it('stores a snapped rectangle without touching the input', () => {
    const before = { b: { x: 0, y: 0 } }
    const l = setStepRect(before, 'a', { x: 5, y: 5, width: 300, height: 140 })
    expect(l.a).toEqual({ x: 0, y: 0, width: 308, height: 132 })
    expect(l.b).toEqual({ x: 0, y: 0 })
    expect(before).toEqual({ b: { x: 0, y: 0 } })
  })
})

describe('nudge', () => {
  const rect = { x: 0, y: 0, width: 242, height: 132 }
  it('moves by one grid step with the arrow keys', () => {
    expect(nudge(rect, 'ArrowRight', false)).toEqual({ ...rect, x: GRID })
    expect(nudge(rect, 'ArrowUp', false)).toEqual({ ...rect, y: -GRID })
    expect(nudge(rect, 'ArrowLeft', false).x).toBe(-GRID)
    expect(nudge(rect, 'ArrowDown', false).y).toBe(GRID)
  })
  it('resizes with Shift: right and down grow, left and up shrink, never below the minimum', () => {
    expect(nudge(rect, 'ArrowRight', true)).toEqual({ ...rect, width: 242 + GRID })
    expect(nudge(rect, 'ArrowDown', true)).toEqual({ ...rect, height: 132 + GRID })
    const small = { x: 0, y: 0, width: 242, height: 110 }
    expect(nudge(small, 'ArrowLeft', true).width).toBe(242)
    expect(nudge(small, 'ArrowUp', true).height).toBe(110)
  })
  it('snaps a node that started off the grid', () => {
    expect(nudge({ x: 290, y: -75, width: 250, height: 120 }, 'ArrowRight', false).x % GRID).toBe(0)
  })
})

describe('resetLayout', () => {
  it('drops the saved layout so the computed one is used again', () => {
    const p = pipeline({ layout: { a: { x: 400, y: 400 } } })
    const r = resetLayout(p)
    expect('layout' in r).toBe(false)
    expect(layoutOf(r)).toEqual(computeLayout(p.steps))
    expect(p.layout).toBeDefined()
  })
})

describe('loading pipeline files', () => {
  it('loads a pipeline without a layout unchanged', () => {
    const p = pipeline()
    expect(normalizePipeline(p)).toEqual(p)
    expect(layoutOf(normalizePipeline(p))).toEqual(computeLayout(p.steps))
  })
  it('keeps a valid layout', () => {
    const p = pipeline({ layout: { a: { x: 22, y: 44, width: 264, height: 132 } } })
    expect(normalizePipeline(p).layout).toEqual(p.layout)
  })
  it('drops malformed entries and an empty result', () => {
    expect(
      sanitizeLayout({ a: { x: 'one', y: 2 }, b: null, c: { x: 1, y: 2, width: -5, height: Number.NaN } })
    ).toEqual({ c: { x: 1, y: 2 } })
    expect(sanitizeLayout('nope')).toBeUndefined()
    expect(sanitizeLayout([])).toBeUndefined()
    expect('layout' in normalizePipeline({ ...pipeline(), layout: { a: { x: Number.NaN, y: 0 } } })).toBe(false)
  })
  it('prunes entries of removed steps', () => {
    expect(pruneLayout({ a: { x: 1, y: 1 }, gone: { x: 2, y: 2 } }, pipeline().steps)).toEqual({ a: { x: 1, y: 1 } })
    expect(pruneLayout({ gone: { x: 2, y: 2 } }, pipeline().steps)).toBeUndefined()
    expect(pruneLayout(undefined, pipeline().steps)).toBeUndefined()
  })
  it('survives a JSON round trip, as when the pipeline file is read after a restart', () => {
    const p = pipeline({ layout: setStepRect(undefined, 'a', { x: 100, y: 50, width: 300, height: 150 }) })
    expect(normalizePipeline(JSON.parse(JSON.stringify(p)))).toEqual(p)
  })
})

describe('upsertPipeline', () => {
  it('replaces in place so saving a layout does not reorder the list', () => {
    const list = [pipeline({ id: '1' }), pipeline({ id: '2' }), pipeline({ id: '3' })]
    const next = upsertPipeline(list, pipeline({ id: '2', name: 'changed' }))
    expect(next.map((p) => p.id)).toEqual(['1', '2', '3'])
    expect(next[1].name).toBe('changed')
  })
  it('appends a new pipeline', () => {
    expect(upsertPipeline([pipeline({ id: '1' })], pipeline({ id: '9' })).map((p) => p.id)).toEqual(['1', '9'])
  })
})

describe('discardPendingSave', () => {
  it('drops the queued save of a pipeline that is being deleted and keeps the others', () => {
    const pending = new Map([
      ['a', 1],
      ['b', 2]
    ])
    expect(discardPendingSave(pending, 'a')).toBe(true)
    expect([...pending.keys()]).toEqual(['b'])
    expect(discardPendingSave(pending, 'a')).toBe(false)
  })
})
