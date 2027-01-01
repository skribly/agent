/*
 * This module stores application-wide state such as projects, settings, agents, themes, and updates.
 * Renderer views use it to read shared state and dispatch application actions.
 * It also holds the address of the current browser tab (the default target of audits), a request from another view
 * to open an address in the Skribly browser, a palette request to open the new session dialog of an agent in the
 * Agents view, the container to show in the Docker view, the count of containers with a problem for the status bar,
 * whether motion is off (before the settings arrive only the system preference is known), and a call wrapper that
 * puts the error message in a notification for button actions. A request to start an agent may carry the folder
 * (a worktree) the new session dialog opens on.
 */

import { create } from 'zustand'
import { stepViewBack, stepViewForward, visitView } from '@shared/view-history'
import { nextProject } from '@shared/project-archive'
import type { AttentionEntry } from '@shared/attention'
import type { SessionParks } from '@shared/session-park'
import type { PolicySnapshot } from '@shared/agent-policy'
import type {
  AgentId,
  AgentInfo,
  AppInfo,
  Project,
  Settings,
  TerminalInfo,
  ThemeData,
  UpdateState
} from '@shared/types'
import { BUILTIN_THEMES } from '@shared/themes'
import { api } from '../lib/api'

export type ViewId =
  | 'home'
  | 'agents'
  | 'tasks'
  | 'code'
  | 'pipelines'
  | 'skills'
  | 'audits'
  | 'browser'
  | 'docker'
  | 'claude'
  | 'themes'
  | 'settings'
  | 'help'
  | 'worktrees'
  | 'resources'
  | 'work'
  | 'plan'
  | 'documents'
  | 'extend'

export interface Toast {
  id: number
  kind: 'ok' | 'error' | 'info'
  text: string
  action?: ToastAction
}

export interface ToastAction {
  label: string
  run: () => void
}

interface State {
  ready: boolean
  info?: AppInfo
  settings?: Settings
  policy?: PolicySnapshot
  projects: Project[]
  projectId?: string
  view: ViewId
  viewBack: ViewId[]
  viewForward: ViewId[]
  goViewBack: () => void
  goViewForward: () => void
  agents: AgentInfo[]
  terminals: TerminalInfo[]
  attention: AttentionEntry[]
  attentionCount: number
  parks: SessionParks
  activity: Record<string, number>
  sessionWindows: string[]
  inboxOpen: boolean
  historyOpen: boolean
  focusTerminal?: string
  focusPipelineWork?: { runId: string; stepId: string }
  theme: ThemeData
  systemDark: boolean
  systemContrast: boolean
  systemReducedMotion: boolean
  update: UpdateState
  toasts: Toast[]
  paletteOpen: boolean
  tourOpen: boolean
  dockOpen: boolean
  cloneOpen: boolean
  stopAgentsOpen: boolean
  labelsOpen: boolean
  labelTarget?: { itemKey: string; title: string }
  browserUrl?: string
  browserOpen?: string
  pendingAgent?: AgentId | 'shell'
  dockerFocus?: string
  dockerProblems?: number
  pendingWorkspace?: string
  setView: (view: ViewId) => void
  setProject: (id?: string) => void
  refreshProjects: () => Promise<void>
  refreshTerminals: () => Promise<void>
  refreshAgents: (force?: boolean) => Promise<void>
  saveSettings: (patch: Partial<Settings>) => Promise<void>
  toast: (kind: Toast['kind'], text: string, action?: ToastAction) => void
  dismiss: (id: number) => void
  set: (patch: Partial<State>) => void
}

let toastId = 0

function readDockOpen(): boolean {
  try {
    return localStorage.getItem('skribly.dock.open') === '1'
  } catch {
    return false
  }
}

let movingThroughHistory = false

export const useApp = create<State>((set, get) => ({
  ready: false,
  projects: [],
  view: 'home',
  viewBack: [],
  viewForward: [],
  agents: [],
  terminals: [],
  attention: [],
  attentionCount: 0,
  parks: {},
  activity: {},
  sessionWindows: [],
  inboxOpen: false,
  historyOpen: false,
  theme: BUILTIN_THEMES[0],
  systemDark: window.matchMedia('(prefers-color-scheme: dark)').matches,
  systemContrast: window.matchMedia('(prefers-contrast: more)').matches,
  systemReducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  update: { status: 'idle' },
  toasts: [],
  paletteOpen: false,
  dockOpen: readDockOpen(),
  cloneOpen: false,
  stopAgentsOpen: false,
  labelsOpen: false,
  tourOpen: false,
  setView: (view) => set({ view }),
  goViewBack: () => {
    const { viewBack, viewForward, view } = get()
    const step = stepViewBack({ back: viewBack, forward: viewForward }, view)
    if (!step.view) return
    movingThroughHistory = true
    set({ view: step.view, viewBack: step.history.back, viewForward: step.history.forward })
    movingThroughHistory = false
  },
  goViewForward: () => {
    const { viewBack, viewForward, view } = get()
    const step = stepViewForward({ back: viewBack, forward: viewForward }, view)
    if (!step.view) return
    movingThroughHistory = true
    set({ view: step.view, viewBack: step.history.back, viewForward: step.history.forward })
    movingThroughHistory = false
  },
  setProject: (projectId) => {
    set({ projectId })
    if (projectId) localStorage.setItem('skribly.project', projectId)
    void api
      .agentPolicy(projectId)
      .then((policy) => set({ policy }))
      .catch(() => undefined)
  },
  refreshProjects: async () => {
    const projects = await api.projectsList()
    set({ projects, projectId: nextProject(get().projects, projects, get().projectId) })
  },
  refreshTerminals: async () => set({ terminals: await api.termList() }),
  refreshAgents: async (force) => set({ agents: await api.agentsDetect(force) }),
  saveSettings: async (patch) => set({ settings: await api.settingsSet(patch) }),
  toast: (kind, text, action) => {
    const id = ++toastId
    set({ toasts: [...get().toasts, { id, kind, text, ...(action ? { action } : {}) }] })
    setTimeout(() => get().dismiss(id), action ? 10_000 : kind === 'error' ? 9000 : 4500)
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  set: (patch) => set(patch)
}))

export const useReduceMotion = (): boolean =>
  useApp((s) => s.systemReducedMotion || Boolean(s.settings?.accessibility.on.includes('motion')))

export const currentProject = (): Project | undefined => {
  const { projects, projectId } = useApp.getState()
  return projects.find((p) => p.id === projectId)
}

export async function attempt<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
  try {
    const result = await fn()
    if (success) useApp.getState().toast('ok', success)
    return result
  } catch (error) {
    useApp.getState().toast('error', (error as Error).message)
    return undefined
  }
}

useApp.subscribe((state, prev) => {
  if (movingThroughHistory || state.view === prev.view) return
  const next = visitView({ back: state.viewBack, forward: state.viewForward }, prev.view, state.view)
  useApp.setState({ viewBack: next.back, viewForward: next.forward })
})
