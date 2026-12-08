/*
 * Demo data of the fork path: a cloned source of the Agent in the demo data folder and one change, built and with two
 * commits over develop, so every button of the card shows. Building, starting, stopping, the pull request draft and
 * removing only change the demo state; nothing is cloned, built, started or sent. It is attached to mockApi in ./mock.
 */

import type { Api } from '@shared/types'
import {
  FORK_BASE_BRANCH,
  FORK_UPSTREAM,
  forkBranch,
  forkNameProblem,
  forkPrText,
  type ForkInfo,
  type ForkState
} from '@shared/agent-fork'

type ForkApi = Pick<
  Api,
  | 'extFork'
  | 'extForkSourcePick'
  | 'extForkSourceClone'
  | 'extForkCreate'
  | 'extForkBuild'
  | 'extForkStart'
  | 'extForkStop'
  | 'extForkPrDraft'
  | 'extForkPrCreate'
  | 'extForkRemove'
>

const AT = '2026-12-08T09:00:00.000Z'

export function createForkMockApi(home: string): ForkApi {
  const root = `${home}/Library/Application Support/Skribly Agent/agent-fork`
  const commits: Record<string, string[]> = {
    'quiet-tray': ['feat(tray): a quiet tray icon while no agent waits', 'test(tray): the quiet icon in the tray menu']
  }
  const make = (name: string): ForkInfo => ({
    name,
    branch: forkBranch(name),
    path: `${root}/worktrees/${name}`,
    baseRef: `origin/${FORK_BASE_BRANCH}`,
    createdAt: AT,
    phase: 'new',
    missing: false,
    ahead: commits[name]?.length ?? 0,
    dirty: false,
    log: []
  })
  let state: ForkState = {
    source: { path: `${root}/source`, cloned: true },
    forks: [
      Object.assign(make('quiet-tray'), {
        phase: 'built' as const,
        builtAt: AT,
        log: ['$ npm ci', 'added 912 packages in 41s', '$ npm run build', '✓ built in 18.40s']
      })
    ]
  }
  const find = (name: string): ForkInfo => {
    const fork = state.forks.find((f) => f.name === name)
    if (!fork) throw new Error(`Nie ma zmiany ${name}.`)
    return fork
  }
  const patch = (name: string, change: Partial<ForkInfo>): ForkInfo => {
    const next = Object.assign({}, find(name), change)
    state = { ...state, forks: state.forks.map((f) => (f.name === name ? next : f)) }
    return next
  }

  return {
    async extFork() {
      return state
    },
    async extForkSourcePick() {
      return state
    },
    async extForkSourceClone() {
      state = { ...state, source: { path: `${root}/source`, cloned: true } }
      return state
    },
    async extForkCreate(name) {
      const problem = forkNameProblem(name)
      if (problem) throw new Error(problem)
      if (state.forks.some((f) => f.name === name)) throw new Error(`Zmiana ${name} już istnieje.`)
      const fork = make(name)
      state = { ...state, forks: [...state.forks, fork] }
      return fork
    },
    async extForkBuild(name) {
      return patch(name, { phase: 'built', builtAt: new Date().toISOString(), log: ['$ npm ci', '$ npm run build'] })
    },
    async extForkStart(name) {
      if (state.running)
        throw new Error(`Działa już wersja deweloperska zmiany ${state.running}. Zatrzymaj ją najpierw.`)
      state = { ...state, running: name }
      return patch(name, { phase: 'running' })
    },
    async extForkStop(name) {
      state = { ...state, running: undefined }
      return patch(name, { phase: 'built', exitCode: 0 })
    },
    async extForkPrDraft(name) {
      const fork = find(name)
      const list = commits[name] ?? []
      return {
        name,
        ...forkPrText(name, list),
        branch: fork.branch,
        base: FORK_BASE_BRANCH,
        upstream: FORK_UPSTREAM,
        commits: list,
        dirty: fork.dirty
      }
    },
    async extForkPrCreate(opts) {
      const url = `https://github.com/${FORK_UPSTREAM}/pull/412`
      patch(opts.name, { pr: url })
      return { url, head: `demo:${forkBranch(opts.name)}`, created: true }
    },
    async extForkRemove(opts) {
      find(opts.name)
      state = {
        ...state,
        running: state.running === opts.name ? undefined : state.running,
        forks: state.forks.filter((f) => f.name !== opts.name)
      }
      return state
    }
  }
}
