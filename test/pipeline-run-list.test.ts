/*
 * The list of pipeline runs after many runs in one session: it shows the newest 30, newest first, and the app does not
 * keep every finished run in memory. The agents, the store and the project are stand-ins.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pipeline, PipelineRun } from '../src/shared/types'

const state = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  calls: [] as string[],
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
  runHeadless: async ({ prompt }: { prompt: string }) => {
    const role = /Jesteś w roli: (\w+)/.exec(prompt)?.[1] ?? '?'
    state.calls.push(role)
    return state.fail.has(role) ? { code: 1, text: '' } : { code: 0, text: `wynik ${role}` }
  }
}))

const { pipelineRun, pipelineRuns } = await import('../src/main/services/pipelines')

const PIPELINE: Pipeline = {
  id: 'pp',
  name: 'Test',
  steps: [{ id: 'plan', agent: 'claude', role: 'plan', prompt: 'p', stage: 1, allowEdits: false }]
} as Pipeline

const finished = (id: string) => {
  const saved = state.store.get('runs') as PipelineRun[] | undefined
  return saved?.find((r) => r.id === id)?.status !== 'running'
}

beforeEach(() => {
  state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-pipe-'))
  state.dirs.push(state.dir)
  state.store = new Map([['pipelines', [PIPELINE]]])
})
afterAll(() => state.dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

describe('pipelineRuns after many runs', () => {
  it('lists the newest 30 runs, newest first', async () => {
    const next = async (done: string[]): Promise<string[]> => {
      if (done.length === 34) return done
      const run = await pipelineRun({ pipelineId: 'pp', projectId: 'p', goal: `cel ${done.length}` })
      await vi.waitFor(() => expect(finished(run.id)).toBe(true))
      return next([...done, run.id])
    }
    const ids = await next([])
    const listed = pipelineRuns()
    expect(listed).toHaveLength(30)
    expect(listed.map((r) => r.id)).toEqual(ids.slice(-30).toReversed())
  })
})
