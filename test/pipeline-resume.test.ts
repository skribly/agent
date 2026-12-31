/*
 * Pipelines that resume: a failed step pauses the run, a run left running by a closed app is paused on the next start,
 * and resuming goes on from the stage that did not finish without running the done steps again. The agents, the store
 * and the project are stand-ins; the handoff file is real.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pipeline, PipelineRun } from '../src/shared/types'

const state = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  calls: [] as string[],
  watched: [] as string[],
  fail: new Set<string>(),
  dir: '',
  dirs: [] as string[]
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
vi.mock('../src/main/services/headless', () => ({
  runHeadless: async (opts: { prompt: string; watchId?: string; watchTitle?: string }) => {
    const { prompt } = opts
    state.watched.push(`${opts.watchId} ${opts.watchTitle}`)
    const role = /Jesteś w roli: (\w+)/.exec(prompt)?.[1] ?? '?'
    state.calls.push(role)
    return state.fail.has(role) ? { code: 1, text: '' } : { code: 0, text: `wynik ${role}` }
  }
}))

const { pipelineResume, pipelineRun, pipelineRuns, recoverPipelineRuns } =
  await import('../src/main/services/pipelines')

const step = (id: string, stage: number) => ({
  id,
  agent: 'claude' as const,
  role: id,
  prompt: 'p',
  stage,
  allowEdits: false
})
const PIPELINE: Pipeline = {
  id: 'pp',
  name: 'Test',
  steps: [step('plan', 1), step('build', 2), step('tests', 2), step('review', 3)]
} as Pipeline

const runOf = (id: string): PipelineRun => {
  const run = pipelineRuns().find((r) => r.id === id)
  if (!run) throw new Error('no run')
  return run
}
const settled = (id: string) => vi.waitFor(() => expect(runOf(id).status).not.toBe('running'))
const statuses = (run: PipelineRun) => run.steps.map((s) => `${s.stepId}:${s.status}`)

beforeEach(() => {
  state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-pipe-'))
  state.dirs.push(state.dir)
  state.store = new Map([['pipelines', [PIPELINE]]])
  state.calls = []
  state.watched = []
  state.fail = new Set()
})
afterAll(() => state.dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

it('gives every step to the watch over sessions under its role and the name of the pipeline', async () => {
  const run = await pipelineRun({ pipelineId: 'pp', projectId: 'p', goal: 'g' })
  await settled(run.id)
  expect(state.watched.toSorted()).toEqual(
    ['build', 'plan', 'review', 'tests'].map((id) => `pipeline:${run.id}:${id} ${id} (Test)`)
  )
})

describe('pipeline resume', () => {
  it('pauses on a failed step and resumes without running the done steps again', async () => {
    state.fail.add('tests')
    const run = await pipelineRun({ pipelineId: 'pp', projectId: 'p', goal: 'g' })
    await settled(run.id)
    expect(runOf(run.id).status).toBe('paused')
    expect(statuses(runOf(run.id))).toEqual(['plan:done', 'build:done', 'tests:failed', 'review:pending'])
    expect(fs.readFileSync(run.handoffFile, 'utf8')).not.toContain('Etap 2')
    state.fail.clear()
    state.calls = []
    pipelineResume(run.id)
    await settled(run.id)
    expect(runOf(run.id).status).toBe('done')
    expect(state.calls.toSorted()).toEqual(['review', 'tests'])
    const handoff = fs.readFileSync(run.handoffFile, 'utf8')
    expect(handoff).toContain('wynik build')
    expect(handoff.match(/## Etap 1/g)).toHaveLength(1)
  })

  it('pauses a run the closed app left running and resumes it from the saved results', async () => {
    const run = await pipelineRun({ pipelineId: 'pp', projectId: 'p', goal: 'g' })
    await settled(run.id)
    const old = structuredClone(runOf(run.id))
    old.id = 'old'
    old.status = 'running'
    old.steps.forEach((s, i) => {
      if (i === 0) return
      s.status = i === 1 ? 'running' : 'pending'
      s.handedOff = false
    })
    state.store.set('runs', [old])
    expect(recoverPipelineRuns(new Date('2026-11-28T12:00:00Z'))).toBe(1)
    const paused = runOf('old')
    expect(paused.status).toBe('paused')
    expect(statuses(paused)).toEqual(['plan:done', 'build:pending', 'tests:pending', 'review:pending'])
    expect(paused.steps[1]?.output).toContain('Przerwane')
    state.calls = []
    pipelineResume('old')
    await settled('old')
    expect(runOf('old').status).toBe('done')
    expect(state.calls.toSorted()).toEqual(['build', 'review', 'tests'])
  })

  it('refuses to resume a run that is not paused', async () => {
    const run = await pipelineRun({ pipelineId: 'pp', projectId: 'p', goal: 'g' })
    await settled(run.id)
    expect(() => pipelineResume(run.id)).toThrow('wstrzymany')
    expect(() => pipelineResume('nope')).toThrow('Nie ma takiego przebiegu')
  })
})
