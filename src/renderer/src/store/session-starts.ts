/*
 * Starts sessions for the New session dialog. openSession makes the worktree when the plan asks for a new one, starts
 * the session and gives it a place in the layout. The starts here run behind the dialog, one after another, because two
 * worktrees of one repository cannot be made at the same moment. They go on when the dialog is closed, and a session
 * that did not start keeps its plan with the reason, so its prompt is not lost: the dialog offers to try it again or to
 * put it back into the form. A session started behind the dialog takes neither the place on screen nor the focus.
 */
import { create } from 'zustand'
import { allowsEdits } from '@shared/permission-mode'
import { agentLabel } from '@shared/session-handoff'
import type { AgentId } from '@shared/types'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { norm, planTitle, type SessionPlan } from '../lib/session-plan'
import { useApp } from './app'
import { useChats } from './chats'
import { useLayout, type Dir } from './layout'

export interface Placement {
  ws?: string
  tabId?: string
  target?: string
  dir?: Dir
  behind?: boolean
}

export interface SessionStart {
  id: number
  plan: SessionPlan
  placement?: Placement
  state: 'waiting' | 'starting' | 'running' | 'failed'
  ws?: string
  error?: string
}

export const isAgent = (kind: SessionPlan['kind']): kind is AgentId => kind !== 'shell' && !kind.startsWith('custom:')

export const nameOfPlan = (plan: SessionPlan): string =>
  planTitle(plan) ||
  (useApp.getState().settings?.customAgents ?? []).find((c) => plan.kind === `custom:${c.id}`)?.name ||
  agentLabel(plan.kind)

export async function openSession(plan: SessionPlan, placement?: Placement): Promise<string> {
  const { projectId, kind, mode, tree } = plan
  const at =
    'path' in tree ? tree : await api.worktreeCreate({ projectId, branch: tree.branch.trim(), base: tree.base })
  const cwd = at.path
  const worktree = at.branch
  const ws = norm(cwd)
  const prompt = plan.prompt.trim()
  const behind = placement?.behind
  const here = placement?.ws === ws ? placement : undefined
  const spot = behind ? { tabId: here?.tabId, behind } : here
  const { place } = useLayout.getState()
  if (mode === 'chat' && isAgent(kind)) {
    const id = useChats.getState().open({
      agent: kind,
      cwd,
      projectId,
      title: planTitle(plan) || agentLabel(kind),
      model: plan.choice?.model,
      allowEdits: allowsEdits(plan.permissionMode),
      permissionMode: plan.permissionMode
    })
    place({ type: 'chat', id }, ws, spot)
    if (prompt) void useChats.getState().send(id, plan.prompt)
    return ws
  }
  const started =
    mode === 'acp'
      ? await api.acpStart({ agentId: plan.acpAgent, cwd, projectId, worktree, prompt: prompt || undefined })
      : await api.termCreate({
          kind,
          cwd,
          projectId,
          prompt: prompt || undefined,
          title: plan.choice?.label,
          name: plan.name || undefined,
          model: plan.choice?.model,
          machine: plan.machine || undefined,
          worktree
        })
  place({ type: 'term', id: started.id }, ws, spot)
  await useApp.getState().refreshTerminals()
  return ws
}

interface SessionStarts {
  starts: SessionStart[]
  add: (plans: readonly SessionPlan[], placement?: Placement) => Promise<SessionStart[]>
  again: (id: number) => Promise<SessionStart[]>
  forget: (gone: (start: SessionStart) => boolean) => void
}

let last = 0
let queue: Promise<unknown> = Promise.resolve()

export const useSessionStarts = create<SessionStarts>((set, get) => {
  const patch = (id: number, change: Partial<SessionStart>): SessionStart | undefined => {
    set({ starts: get().starts.map((s) => (s.id === id ? Object.assign({}, s, change) : s)) })
    return get().starts.find((s) => s.id === id)
  }
  const run = async (id: number): Promise<SessionStart | undefined> => {
    const start = patch(id, { state: 'starting', error: undefined })
    if (!start) return undefined
    try {
      const ws = await openSession(start.plan, { ...start.placement, behind: true })
      return patch(id, { state: 'running', ws })
    } catch (error) {
      return patch(id, { state: 'failed', error: (error as Error).message })
    }
  }
  const line = async (ids: number[]): Promise<SessionStart[]> => {
    const done = ids.map((id) => {
      const mine = queue.then(() => run(id))
      queue = mine
      return mine
    })
    return (await Promise.all(done)).filter((start) => start !== undefined)
  }
  return {
    starts: [],
    add: (plans, placement) => {
      const added = plans.map((plan): SessionStart => ({ id: ++last, plan, placement, state: 'waiting' }))
      set({ starts: [...get().starts, ...added] })
      return line(added.map((start) => start.id))
    },
    again: (id) => {
      patch(id, { state: 'waiting', error: undefined })
      return line([id])
    },
    forget: (gone) => set({ starts: get().starts.filter((start) => isPending(start) || !gone(start)) })
  }
})

export const isPending = (start: SessionStart): boolean => start.state === 'waiting' || start.state === 'starting'
export const anyPending = (state: { starts: SessionStart[] }): boolean => state.starts.some(isPending)

export function tellFailed(starts: readonly SessionStart[]): void {
  for (const { plan, state, error } of starts) {
    if (state !== 'failed') continue
    const name = nameOfPlan(plan)
    const why = tr(error || '')
    const text = tr(`Sesja „${name}” nie ruszyła. Jej wiadomość czeka w oknie Nowa sesja. Powód: ${why}`)
    useApp.getState().toast('error', text)
  }
}
