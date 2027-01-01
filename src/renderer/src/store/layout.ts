/*
 * This module stores the renderer layout state, including panels, docking, and view dimensions.
 * The application shell and views use it to keep the workspace layout consistent.
 *
 * The layout works like a multiplexer: workspace (repository or worktree), tabs, split tree, panels. The
 * main process holds the terminals; here is only where each panel stands. The layout survives a restart.
 * Splitting a panel in the same direction puts the new panel beside it, otherwise a new split appears.
 * Without hints a tab holds as many panels as Settings allows (three by default) and then a new tab opens, so panels do
 * not get too narrow; a new panel stands beside the others or below them, as Settings says. A panel placed behind takes
 * neither the tab on screen nor the focus nor the place of a maximised panel.
 */

import { create } from 'zustand'
import { api } from '../lib/api'
import { DEFAULT_PREFERENCES, tabIsFull, type PanelPrefs } from '@shared/preferences'
import { useApp } from './app'

const panelPrefs = (): PanelPrefs => useApp.getState().settings?.panels ?? DEFAULT_PREFERENCES.panels

export type PaneRef = { type: 'term' | 'chat'; id: string }
export type Dir = 'row' | 'col'
export type Node = { type: 'leaf'; pane: PaneRef } | { type: 'split'; dir: Dir; sizes: number[]; children: Node[] }

const patchTab = (tab: TabLayout, patch: Partial<TabLayout>): TabLayout => ({ ...tab, ...patch })

export interface TabLayout {
  id: string
  title: string
  workspace: string
  root: Node | null
  focused?: string
  zoomed?: string
}

interface Saved {
  tabs: TabLayout[]
  active: Record<string, string>
  workspace?: string
}

interface LayoutState extends Saved {
  loaded: boolean
  load: () => Promise<void>
  setWorkspace: (ws: string) => void
  openWorkspace: (ws: string) => void
  addTab: (ws: string, title?: string) => string
  closeTab: (id: string) => void
  activate: (ws: string, tabId: string) => void
  renameTab: (id: string, title: string) => void
  place: (
    pane: PaneRef,
    ws: string,
    opts?: { tabId?: string; target?: string; dir?: Dir; newTab?: boolean; behind?: boolean }
  ) => void
  remove: (paneId: string) => void
  resize: (tabId: string, path: number[], sizes: number[]) => void
  focus: (tabId: string, paneId: string) => void
  zoom: (tabId: string, paneId?: string) => void
  locate: (paneId: string) => TabLayout | undefined
}

export const leaves = (node: Node | null): PaneRef[] =>
  !node ? [] : node.type === 'leaf' ? [node.pane] : node.children.flatMap(leaves)

function without(node: Node | null, id: string): Node | null {
  if (!node) return null
  if (node.type === 'leaf') return node.pane.id === id ? null : node
  const kept: Array<{ child: Node; size: number }> = []
  node.children.forEach((c, i) => {
    const next = without(c, id)
    if (next) kept.push({ child: next, size: node.sizes[i] })
  })
  if (!kept.length) return null
  if (kept.length === 1) return kept[0].child
  const total = kept.reduce((s, k) => s + k.size, 0)
  return { ...node, children: kept.map((k) => k.child), sizes: kept.map((k) => k.size / total) }
}

function insert(node: Node, target: string, dir: Dir, pane: PaneRef): Node {
  if (node.type === 'leaf') {
    return node.pane.id === target
      ? { type: 'split', dir, sizes: [0.5, 0.5], children: [node, { type: 'leaf', pane }] }
      : node
  }
  const at = node.children.findIndex((c) => c.type === 'leaf' && c.pane.id === target)
  if (at >= 0 && node.dir === dir) {
    const share = node.sizes[at] / 2
    const sizes = [...node.sizes]
    sizes.splice(at, 1, share, share)
    const children = [...node.children]
    children.splice(at + 1, 0, { type: 'leaf', pane })
    return { ...node, sizes, children }
  }
  return { ...node, children: node.children.map((c) => insert(c, target, dir, pane)) }
}

function setSizes(node: Node, path: number[], sizes: number[]): Node {
  if (node.type === 'leaf') return node
  if (!path.length) return { ...node, sizes }
  const [head, ...rest] = path
  return { ...node, children: node.children.map((c, i) => (i === head ? setSizes(c, rest, sizes) : c)) }
}

const newId = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

let saveTimer: ReturnType<typeof setTimeout> | undefined

export const useLayout = create<LayoutState>((set, get) => {
  const save = () => {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      const { tabs, active, workspace } = get()
      void api.layoutSet({ tabs, active, workspace } satisfies Saved).catch(() => undefined)
    }, 500)
  }
  const update = (patch: Partial<Saved>) => {
    set(patch)
    save()
  }
  const tabsOf = (ws: string) => get().tabs.filter((t) => t.workspace === ws)

  return {
    tabs: [],
    active: {},
    loaded: false,
    load: async () => {
      if (get().loaded) return
      const saved = (await api.layoutGet().catch(() => null)) as Saved | null
      set({ tabs: saved?.tabs || [], active: saved?.active || {}, workspace: saved?.workspace, loaded: true })
    },
    setWorkspace: (ws) => update({ workspace: ws }),
    openWorkspace: (ws) => {
      if (get().tabs.some((t) => t.workspace === ws)) update({ workspace: ws })
      else get().addTab(ws)
    },
    addTab: (ws, title) => {
      const id = newId()
      const n = tabsOf(ws).length + 1
      update({
        tabs: [...get().tabs, { id, title: title || `Karta ${n}`, workspace: ws, root: null }],
        active: { ...get().active, [ws]: id },
        workspace: ws
      })
      return id
    },
    closeTab: (id) => {
      const tab = get().tabs.find((t) => t.id === id)
      const tabs = get().tabs.filter((t) => t.id !== id)
      const active = { ...get().active }
      if (tab && active[tab.workspace] === id) {
        const rest = tabs.filter((t) => t.workspace === tab.workspace)
        if (rest.length) active[tab.workspace] = rest[rest.length - 1].id
        else delete active[tab.workspace]
      }
      update({ tabs, active })
    },
    activate: (ws, tabId) => update({ active: { ...get().active, [ws]: tabId }, workspace: ws }),
    renameTab: (id, title) => update({ tabs: get().tabs.map((t) => (t.id === id ? patchTab(t, { title }) : t)) }),
    place: (pane, ws, opts = {}) => {
      if (get().tabs.some((t) => leaves(t.root).some((p) => p.id === pane.id))) return
      let tabs = [...get().tabs]
      let tabId = opts.newTab ? undefined : opts.tabId || get().active[ws]
      let tab = tabs.find((t) => t.id === tabId && t.workspace === ws)
      if (tab && !opts.target && tabIsFull(leaves(tab.root).length, panelPrefs().perTab)) tab = undefined
      if (!tab) {
        tabId = newId()
        tab = {
          id: tabId,
          title: `Karta ${tabs.filter((t) => t.workspace === ws).length + 1}`,
          workspace: ws,
          root: null
        }
        tabs.push(tab)
      }
      const placedId = tab.id
      const leaf: Node = { type: 'leaf', pane }
      const split = panelPrefs().split
      let root: Node
      if (!tab.root) root = leaf
      else if (opts.target && leaves(tab.root).some((p) => p.id === opts.target))
        root = insert(tab.root, opts.target, opts.dir || split, pane)
      else if (tab.root.type === 'split' && tab.root.dir === split) {
        const n = tab.root.children.length + 1
        root = { ...tab.root, children: [...tab.root.children, leaf], sizes: Array(n).fill(1 / n) }
      } else root = { type: 'split', dir: split, sizes: [0.5, 0.5], children: [tab.root, leaf] }
      const { behind } = opts
      const shown = (t: TabLayout) =>
        behind && t.focused ? { focused: t.focused, zoomed: t.zoomed } : { focused: pane.id, zoomed: undefined }
      tabs = tabs.map((t) => (t.id === placedId ? patchTab(t, { root, ...shown(t) }) : t))
      const { active } = get()
      update({ tabs, active: { ...active, [ws]: (behind && active[ws]) || tab.id } })
    },
    remove: (paneId) => {
      const tabs = get().tabs.map((t) => {
        if (!leaves(t.root).some((p) => p.id === paneId)) return t
        const root = without(t.root, paneId)
        const rest = leaves(root)
        return patchTab(t, {
          root,
          focused: t.focused === paneId ? rest[0]?.id : t.focused,
          zoomed: t.zoomed === paneId ? undefined : t.zoomed
        })
      })
      update({ tabs })
    },
    resize: (tabId, path, sizes) =>
      update({
        tabs: get().tabs.map((t) =>
          t.id === tabId && t.root ? patchTab(t, { root: setSizes(t.root, path, sizes) }) : t
        )
      }),
    focus: (tabId, paneId) => {
      const tab = get().tabs.find((t) => t.id === tabId)
      if (!tab || tab.focused === paneId) return
      update({ tabs: get().tabs.map((t) => (t.id === tabId ? patchTab(t, { focused: paneId }) : t)) })
    },
    zoom: (tabId, paneId) =>
      update({
        tabs: get().tabs.map((t) =>
          t.id === tabId ? patchTab(t, { zoomed: paneId && t.zoomed !== paneId ? paneId : undefined }) : t
        )
      }),
    locate: (paneId) => get().tabs.find((t) => leaves(t.root).some((p) => p.id === paneId))
  }
})
