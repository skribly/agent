/*
 * Demo data of the Worktrees view: a board built from the demo projects, their worktrees in ./mock and a few more
 * trees with fixed states (changes, merged, pushed, locked, detached, a folder that is gone), so every badge and every
 * reason a removal is refused can be seen. Panes come from the demo terminals. Removal applies the same shared rules
 * as the main process. Two trees of the first project conflict with each other. The flags `?demo=worktrees-empty` and
 * `?demo=worktrees-error` show the empty and error states.
 */

import type { Api, Project, TerminalInfo, Worktree } from '@shared/types'
import { removalBlockers, treeOfFolder, type WorktreePane, type WorktreeRow } from '@shared/worktree-board'

type WorktreesApi = Pick<Api, 'worktreeBoard' | 'worktreeConflicts' | 'worktreeRemoveChecked'>

interface Context {
  projects: () => Project[]
  trees: (project: Project) => Worktree[]
  panes: () => TerminalInfo[]
  drop: (project: Project, path: string) => void
  has: (flag: string) => boolean
}

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

type State = Partial<Omit<WorktreeRow, 'projectId' | 'projectName' | 'path' | 'branch' | 'main' | 'panes'>> & {
  subject: string
  age: number
}

const STATES: Record<string, State> = {
  main: { subject: 'Scal WEB-139: zmiana czasu', age: 3 * HOUR, upstream: 'origin/main', ahead: 0, behind: 2 },
  develop: { subject: 'Eksport opóźnień do CSV (#2047)', age: 40 * MIN, upstream: 'origin/develop', ahead: 1 },
  'fix/WEB-150-wcag-formularze': {
    subject: 'Etykiety pól formularza ustawień',
    age: 25 * MIN,
    changes: 3,
    aheadMain: 4,
    behindMain: 1
  },
  'feature/WEB-147-galeria': {
    subject: 'Lightbox galerii z pułapką fokusu',
    age: 2 * HOUR,
    upstream: 'origin/feature/WEB-147-galeria',
    ahead: 0,
    behind: 0,
    aheadMain: 6,
    pushed: true
  },
  'feature/WEB-139-zmiana-czasu': {
    subject: 'Minuty do odjazdu liczone z UTC',
    age: 2 * DAY,
    upstream: 'origin/feature/WEB-139-zmiana-czasu',
    ahead: 0,
    behind: 0,
    merged: true,
    pushed: true
  },
  'chore/aktualizacja-zaleznosci': {
    subject: 'Vite 7 i Vitest 4',
    age: 5 * DAY,
    upstream: 'origin/chore/aktualizacja-zaleznosci',
    ahead: 0,
    behind: 0,
    aheadMain: 2,
    behindMain: 9,
    pushed: true
  },
  'feature/2051-limity-zapytan': {
    subject: 'Limit zapytań na klucz API',
    age: 50 * MIN,
    upstream: 'origin/feature/2051-limity-zapytan',
    ahead: 2,
    behind: 0,
    aheadMain: 5
  },
  '': { subject: 'Próba: cache odpowiedzi w Redisie', age: 12 * DAY, detached: true, aheadMain: 1, behindMain: 14 },
  'API-21-form-request': { subject: 'FormRequest dla wpisów', age: 3 * DAY, missing: true, changes: null }
}

const EXTRA: Record<string, Array<{ branch: string; locked?: boolean }>> = {
  'demo-web': [{ branch: 'feature/WEB-139-zmiana-czasu' }, { branch: 'chore/aktualizacja-zaleznosci' }],
  'demo-api': [{ branch: 'feature/2051-limity-zapytan' }, { branch: '' }],
  'demo-notes': [{ branch: 'API-21-form-request' }]
}

const CONFLICT = ['feature/WEB-147-galeria', 'fix/WEB-150-wcag-formularze']

const removed = new Set<string>()

function treesOf(ctx: Context, project: Project): Worktree[] {
  const own = ctx.trees(project)
  const root = own.find((w) => w.main)?.path || project.path
  const base = `${root.replace(/\/[^/]+$/, '')}/.worktrees/${project.name}`
  const extra = (EXTRA[project.id] || []).map((e, i) => ({
    path: `${base}/${e.branch.replace(/[\\/]+/g, '-') || `spike-${i}`}`,
    branch: e.branch,
    head: `${(i + 7).toString(16).repeat(40)}`.slice(0, 40),
    main: false,
    locked: e.locked
  }))
  return [...own, ...extra].filter((w) => !removed.has(w.path))
}

function rowOf(project: Project, tree: Worktree, panes: WorktreePane[], now: number): WorktreeRow {
  const state = STATES[tree.main ? project.config.baseBranch || 'main' : tree.branch] || {
    subject: 'Nowa gałąź',
    age: 30 * MIN
  }
  const { subject, age, ...rest } = state
  const row: WorktreeRow = {
    projectId: project.id,
    projectName: project.name,
    path: tree.path,
    branch: tree.branch,
    detached: !tree.branch,
    main: tree.main,
    locked: Boolean(tree.locked),
    missing: false,
    head: tree.head,
    commit: { hash: tree.head, subject, time: now - age },
    mainBranch: project.config.baseBranch || 'main',
    aheadMain: 0,
    behindMain: 0,
    changes: 0,
    merged: tree.main,
    pushed: false,
    panes,
    ...rest
  }
  if (row.upstream && row.ahead === 0) row.pushed = true
  return row
}

export function createWorktreesMockApi(ctx: Context): WorktreesApi {
  const board = () => {
    const now = Date.now()
    const all = ctx.projects().flatMap((p) => treesOf(ctx, p).map((tree) => ({ project: p, tree })))
    const owner = new Map<string, WorktreePane[]>()
    for (const t of ctx.panes()) {
      if (t.status === 'exited') continue
      const tree = treeOfFolder(
        all.map((x) => x.tree.path),
        t.cwd
      )
      if (tree)
        owner.set(tree, [
          ...(owner.get(tree) || []),
          { id: t.id, title: t.name || t.title, agent: t.agent, kind: t.kind }
        ])
    }
    return all.map(({ project, tree }) => rowOf(project, tree, owner.get(tree.path) || [], now))
  }
  return {
    async worktreeBoard() {
      await wait(ctx.has('worktrees-slow') ? 4000 : 260)
      if (ctx.has('worktrees-error')) throw new Error('git: nie udało się uruchomić polecenia (demo).')
      if (ctx.has('worktrees-empty')) return { rows: [], errors: [], readAt: Date.now() }
      return clone({ rows: board(), errors: [], readAt: Date.now() })
    },
    async worktreeConflicts() {
      await wait(500)
      const paths = CONFLICT.map((branch) => board().find((row) => row.branch === branch))
      const [a, b] = ctx.has('worktrees-empty') ? [] : paths
      const files = ['src/components/SettingsForm.tsx', 'src/styles/forms.css']
      const pairs = a && b ? [{ projectId: a.projectId, paths: [a.path, b.path] as [string, string], files }] : []
      return { pairs, skipped: 0, oldGit: false, failed: false }
    },
    async worktreeRemoveChecked({ projectId, path }) {
      await wait(400)
      const row = board().find((r) => r.projectId === projectId && r.path === path)
      if (!row) throw new Error('Tego drzewa nie ma już na liście git worktree.')
      const blockers = removalBlockers(row)
      if (blockers.length) throw new Error(blockers.join(' · '))
      removed.add(path)
      const project = ctx.projects().find((p) => p.id === projectId)
      if (project) ctx.drop(project, path)
    }
  }
}
