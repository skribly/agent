/*
 * Tests of pipelines under the limit brake: a manually started or resumed run starts its first stage immediately and
 * holds later Claude steps; a scheduled run holds at every Claude step; a lifted pipeline run skips the brake as a
 * whole; lifting one waiting run releases the whole run (so later Claude stages do not wait again) while other runs
 * stay held and forgets the lift when the run ends, stops or pauses; a held step never appears as a waiting question;
 * stopping works while waiting; and recoverPipelineRuns recovers a run that was waiting when the app closed.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LimitHold, Pipeline, PipelineRun } from '@shared/types'

const state = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  calls: [] as string[],
  fail: new Set<string>(),
  dir: '',
  dirs: [] as string[],
  hold: undefined as LimitHold | undefined,
  triggers: new Set<() => void>()
}))

vi.mock('../src/main/store', () => ({
  readJson: <T>(name: string, fallback: T): T =>
    state.store.has(name) ? (JSON.parse(JSON.stringify(state.store.get(name))) as T) : fallback,
  writeJson: (name: string, value: unknown) => void state.store.set(name, JSON.parse(JSON.stringify(value)))
}))
vi.mock('../src/main/bus', () => ({ emit: () => undefined }))
vi.mock('../src/main/legacy', () => ({ PROJECT_DIR: '.skribly' }))
vi.mock('../src/main/services/git', () => ({ excludeLocally: async () => undefined }))
vi.mock('../src/main/services/projects', () => ({ getProject: (id: string) => ({ id, path: state.dir }) }))
vi.mock('../src/main/services/limit-brake', () => ({
  claudeHold: (agent = 'claude') => (agent === 'claude' && state.hold ? { ...state.hold } : undefined),
  onBrakeTrigger: (listener: () => void) => {
    state.triggers.add(listener)
    return () => state.triggers.delete(listener)
  }
}))
vi.mock('../src/main/services/headless', () => ({
  runHeadless: async ({ prompt }: { prompt: string }) => {
    const role = /Jesteś w roli: (\w+)/.exec(prompt)?.[1] ?? '?'
    state.calls.push(role)
    return state.fail.has(role) ? { code: 1, text: '' } : { code: 0, text: `wynik ${role}` }
  }
}))

const {
  liftPipelineRun,
  pipelineAnswer,
  pipelineResume,
  pipelineRun,
  pipelineRuns,
  pipelineStop,
  pipelineWaiting,
  pipelineWithdraw,
  recoverPipelineRuns
} = await import('../src/main/services/pipelines')

const step = (id: string, agent: 'claude' | 'codex', stage: number) => ({
  id,
  agent,
  role: id,
  prompt: 'p',
  stage,
  allowEdits: false
})

const PIPELINE: Pipeline = {
  id: 'pp',
  name: 'Test',
  description: '',
  steps: [step('plan', 'claude', 1), step('build', 'codex', 2), step('review', 'claude', 3)]
}

const HOLD: LimitHold = {
  window: 'five_hour',
  minutes: 300,
  usedPercent: 85,
  resetsAt: Date.now() + 3_600_000
}

const runOf = (id: string): PipelineRun => {
  const run = pipelineRuns().find((r) => r.id === id)
  if (!run) throw new Error('no run')
  return run
}

beforeEach(() => {
  state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-pipe-brake-'))
  state.dirs.push(state.dir)
  state.store = new Map([['pipelines', [PIPELINE]]])
  state.calls = []
  state.fail = new Set()
  state.hold = undefined
})

afterAll(() => state.dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

describe('pipelines with limit brake', () => {
  it('starts the first manual stage at once, holds later Claude steps, and lifts only one run', async () => {
    state.hold = HOLD
    const first = await pipelineRun({ pipelineId: 'pp', projectId: 'p', goal: 'g1' })
    const second = await pipelineRun({ pipelineId: 'pp', projectId: 'p', goal: 'g2' })

    await vi.waitFor(() => {
      expect(runOf(first.id).hold).toEqual(HOLD)
      expect(runOf(second.id).hold).toEqual(HOLD)
    })
    expect(runOf(first.id).steps.map((s) => `${s.stepId}:${s.status}`)).toEqual([
      'plan:done',
      'build:done',
      'review:waiting'
    ])
    expect(runOf(first.id).steps[2]?.hold).toEqual(HOLD)

    expect(liftPipelineRun(first.id)).toBe(true)
    expect(liftPipelineRun(first.id)).toBe(false)
    await vi.waitFor(() => expect(runOf(first.id).status).toBe('done'))
    expect(runOf(first.id).hold).toBeUndefined()
    expect(runOf(second.id).status).toBe('running')
    expect(runOf(second.id).hold).toEqual(HOLD)

    pipelineStop(second.id)
    await vi.waitFor(() => expect(runOf(second.id).status).toBe('stopped'))
  })

  it('holds every Claude step of a scheduled run and skips the brake for a lifted run', async () => {
    state.hold = HOLD
    const scheduled = await pipelineRun({ pipelineId: 'pp', projectId: 'p', goal: 'sched' }, 'scheduled')
    await vi.waitFor(() => expect(runOf(scheduled.id).steps[0]?.status).toBe('waiting'))
    expect(runOf(scheduled.id).hold).toEqual(HOLD)
    expect(state.calls).toEqual([])
    pipelineStop(scheduled.id)
    await vi.waitFor(() => expect(runOf(scheduled.id).status).toBe('stopped'))
    expect(runOf(scheduled.id).hold).toBeUndefined()
    expect(runOf(scheduled.id).steps[0]?.status).toBe('skipped')

    const lifted = await pipelineRun({ pipelineId: 'pp', projectId: 'p', goal: 'lifted' }, 'lifted')
    await vi.waitFor(() => expect(runOf(lifted.id).status).toBe('done'))
    expect(state.calls).toEqual(['plan', 'build', 'review'])
  })

  it('recovers a run that waited on the brake when the app closed and resumes its next stage at once', async () => {
    state.hold = HOLD
    const run = await pipelineRun({ pipelineId: 'pp', projectId: 'p', goal: 'g' })
    await vi.waitFor(() => expect(runOf(run.id).steps[2]?.status).toBe('waiting'))

    const snapshot = structuredClone(runOf(run.id))
    snapshot.id = 'closed-wait'
    pipelineStop(run.id)
    await vi.waitFor(() => expect(runOf(run.id).status).toBe('stopped'))

    state.store.set('runs', [snapshot])
    expect(recoverPipelineRuns(new Date('2026-12-07T12:00:00Z'))).toBe(1)
    const recovered = runOf('closed-wait')
    expect(recovered.status).toBe('paused')
    expect(recovered.hold).toBeUndefined()
    expect(recovered.steps[2]?.status).toBe('pending')
    expect(recovered.steps[2]?.hold).toBeUndefined()
    expect(recovered.steps[2]?.output).toContain('Przerwane')

    state.calls = []
    pipelineResume('closed-wait')
    await vi.waitFor(() => expect(runOf('closed-wait').status).toBe('done'))
    expect(state.calls).toEqual(['review'])
  })

  it('resumes the first unfinished stage at once and holds a later Claude stage until the hold ends', async () => {
    const threeClaude: Pipeline = {
      id: 'p3',
      name: 'Three Claude',
      description: '',
      steps: [step('one', 'claude', 1), step('two', 'claude', 2), step('three', 'claude', 3)]
    }
    state.store.set('pipelines', [threeClaude])
    state.fail.add('two')
    const initial = await pipelineRun({ pipelineId: 'p3', projectId: 'p', goal: 'g' })
    await vi.waitFor(() => expect(runOf(initial.id).status).toBe('paused'))

    state.fail.clear()
    state.hold = HOLD
    state.calls = []
    pipelineResume(initial.id)
    await vi.waitFor(() => expect(runOf(initial.id).steps[2]?.status).toBe('waiting'))
    expect(state.calls).toEqual(['two'])
    expect(runOf(initial.id).hold).toEqual(HOLD)

    state.hold = undefined
    for (const listener of state.triggers) listener()
    await vi.waitFor(() => expect(runOf(initial.id).status).toBe('done'))
    expect(state.calls).toEqual(['two', 'three'])
  })

  it('lifts the hold for the whole run without lifting other runs, and forgets it on pause', async () => {
    const fourClaude: Pipeline = {
      id: 'p4',
      name: 'Four Claude',
      description: '',
      steps: [step('one', 'claude', 1), step('two', 'claude', 2), step('three', 'claude', 3), step('four', 'claude', 4)]
    }
    state.store.set('pipelines', [fourClaude])
    state.hold = HOLD
    const first = await pipelineRun({ pipelineId: 'p4', projectId: 'p', goal: 'g1' })
    const second = await pipelineRun({ pipelineId: 'p4', projectId: 'p', goal: 'g2' })

    await vi.waitFor(() => {
      expect(runOf(first.id).steps[1]?.status).toBe('waiting')
      expect(runOf(second.id).steps[1]?.status).toBe('waiting')
    })

    expect(pipelineWaiting()).toEqual([])
    expect(() => pipelineAnswer({ runId: first.id, stepId: 'two', choice: 'Tak' })).toThrow(
      'To pytanie już nie czeka na odpowiedź.'
    )
    expect(() => pipelineWithdraw({ runId: first.id, stepId: 'two' })).toThrow('To pytanie już nie czeka na odpowiedź.')

    expect(liftPipelineRun(first.id)).toBe(true)
    await vi.waitFor(() => expect(runOf(first.id).status).toBe('done'))
    expect(runOf(first.id).steps.map((s) => s.status)).toEqual(['done', 'done', 'done', 'done'])
    expect(runOf(second.id).steps[1]?.status).toBe('waiting')
    expect(runOf(second.id).hold).toEqual(HOLD)

    state.fail.add('three')
    expect(liftPipelineRun(second.id)).toBe(true)
    await vi.waitFor(() => expect(runOf(second.id).status).toBe('paused'))
    expect(runOf(second.id).steps.map((s) => `${s.stepId}:${s.status}`)).toEqual([
      'one:done',
      'two:done',
      'three:failed',
      'four:pending'
    ])

    state.fail.clear()
    state.calls = []
    pipelineResume(second.id)
    await vi.waitFor(() => expect(runOf(second.id).steps[3]?.status).toBe('waiting'))
    expect(state.calls).toEqual(['three'])
    expect(runOf(second.id).hold).toEqual(HOLD)

    pipelineStop(second.id)
    await vi.waitFor(() => expect(runOf(second.id).status).toBe('stopped'))
  })
})
