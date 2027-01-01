/*
 * Every step of a pipeline is known to the watch over sessions under its role and the name of the pipeline, so two steps
 * that change one file can be told apart. The agents, the store and the project are stand-ins.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ dir: '', watched: [] as string[], store: new Map<string, unknown>() }))

vi.mock('../src/main/store', () => ({
  readJson: <T>(name: string, fallback: T): T => (state.store.get(name) as T | undefined) ?? fallback,
  writeJson: (name: string, value: unknown) => void state.store.set(name, structuredClone(value))
}))
vi.mock('../src/main/bus', () => ({ emit: () => undefined }))
vi.mock('../src/main/services/git', () => ({ excludeLocally: async () => undefined }))
vi.mock('../src/main/services/projects', () => ({ getProject: (id: string) => ({ id, path: state.dir }) }))
vi.mock('../src/main/services/headless', () => ({
  runHeadless: async (opts: { watchId?: string; watchTitle?: string }) => {
    state.watched.push(`${opts.watchId} ${opts.watchTitle}`)
    return { code: 0, text: 'done' }
  }
}))

const { pipelineRun, pipelineRuns } = await import('../src/main/services/pipelines')

const step = (id: string, role: string) => ({ id, agent: 'claude', role, prompt: 'p', stage: 1, allowEdits: true })

afterAll(() => fs.rmSync(state.dir, { recursive: true, force: true }))

it('gives every step to the watch under its role and the name of the pipeline', async () => {
  state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-pipe-'))
  const steps = [step('api', 'Backend'), step('web', 'Frontend')]
  state.store.set('pipelines', [{ id: 'both', name: 'Both sides', description: '', steps }])
  const run = await pipelineRun({ pipelineId: 'both', projectId: 'p', goal: 'g' })
  await vi.waitFor(() => expect(pipelineRuns().find((one) => one.id === run.id)?.status).toBe('done'))
  expect(state.watched.toSorted()).toEqual([
    `pipeline:${run.id}:api Backend (Both sides)`,
    `pipeline:${run.id}:web Frontend (Both sides)`
  ])
})
