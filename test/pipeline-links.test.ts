/*
 * Pipeline handoff files and links: the run folder under `.skribly/runs` is made and handoff.md written, read and
 * appended without following a symbolic link, so a link planted in a cloned repository never writes or reads outside.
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
  dirs: [] as string[],
  beforeResult: undefined as undefined | (() => void)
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
    state.beforeResult?.()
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

const runOf = (id: string): PipelineRun => {
  const run = pipelineRuns().find((r) => r.id === id)
  if (!run) throw new Error('no run')
  return run
}
const settled = (id: string) => vi.waitFor(() => expect(runOf(id).status).not.toBe('running'))
const outside = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-pipe-outside-'))
  state.dirs.push(dir)
  return dir
}

beforeEach(() => {
  state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-pipe-'))
  state.dirs.push(state.dir)
  state.store = new Map([['pipelines', [PIPELINE]]])
  state.calls = []
  state.fail = new Set()
  state.beforeResult = undefined
})
afterAll(() => state.dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

describe('pipeline handoff files', () => {
  it('writes the handoff of a plain project and finishes the run', async () => {
    const run = await pipelineRun({ pipelineId: 'pp', projectId: 'p1', goal: 'g' })
    await settled(run.id)
    expect(fs.readFileSync(run.handoffFile, 'utf8')).toContain('wynik plan')
  })

  it('refuses to start when `.skribly/runs` links outside the project', async () => {
    const away = outside()
    fs.mkdirSync(path.join(state.dir, '.skribly'))
    fs.symlinkSync(away, path.join(state.dir, '.skribly', 'runs'))
    await expect(pipelineRun({ pipelineId: 'pp', projectId: 'p1', goal: 'g' })).rejects.toThrow(/.+/)
    expect(fs.readdirSync(away)).toEqual([])
  })

  it('does not append a step result through a handoff.md replaced by a link while the step runs', async () => {
    const away = outside()
    const target = path.join(away, 'target.md')
    fs.writeFileSync(target, 'outside\n')
    state.beforeResult = () => {
      const runs = path.join(state.dir, '.skribly', 'runs')
      for (const id of fs.readdirSync(runs)) {
        const file = path.join(runs, id, 'handoff.md')
        fs.rmSync(file)
        fs.symlinkSync(target, file)
      }
    }
    const run = await pipelineRun({ pipelineId: 'pp', projectId: 'p1', goal: 'g' })
    await vi.waitFor(() => expect(runOf(run.id).status).not.toBe('running'))
    expect(fs.readFileSync(target, 'utf8')).toBe('outside\n')
  })
})
