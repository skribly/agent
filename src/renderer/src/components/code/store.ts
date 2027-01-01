/*
 * Defines and persists the state of code tabs, searches, panels, and editor requests.
 * It is used by code components to coordinate project files and their navigation state.
 *
 * State of the Code view: editor tabs (remembered per project), recently opened files, the bottom panel and
 * search. A new .md, .markdown, .html or .htm tab opened from the file tree (no line to jump to) starts as a rendered
 * preview.
 * File contents live in the Monaco models (./models); only tab metadata is here. A new tab opens
 * next to the active one. A diff is fetched anew on every open, because the file may have changed; the diff of a commit
 * never changes, so it is kept. The scope of the review page is remembered, the range chosen on it only until another
 * project is opened. A full or blocked localStorage is tolerated silently.
 */

import { create } from 'zustand'
import type { SearchMatch } from '@shared/types'
import type { CommitDiff, CommitFile } from '@shared/commit-files'
import type { ReviewRange } from '@shared/compare-range'
import { reviewScope, type ReviewScope } from '@shared/review'
import { markdownPreviewOnOpen } from '@shared/markdown-preview'
import { htmlPreviewOnOpen } from '@shared/html-preview'
import { filePreviewOnOpen } from '@shared/file-preview'
import { pushClosed } from '@shared/closed-tabs'
import type { AgentAction } from './prompt'

export type FileStat = { mtimeMs: number; size: number } | null

export type Tab =
  | {
      kind: 'file'
      id: string
      path: string
      language: string
      loaded: boolean
      dirty: boolean
      tooLarge?: boolean
      stat?: FileStat
      external?: 'changed' | 'deleted'
      preview?: boolean
      scripts?: boolean
    }
  | {
      kind: 'diff'
      id: string
      path: string
      staged: boolean
      data?: { original: string; modified: string; language: string }
    }
  | { kind: 'commit'; id: string; hash: string; path: string; from?: string; data?: CommitDiff }
  | { kind: 'history'; id: string }
  | { kind: 'review'; id: string }

export interface Reveal {
  path: string
  line: number
  col?: number
  len?: number
}

export interface AgentRequest {
  action: AgentAction
  path: string
  startLine: number
  endLine: number
  code: string
  language: string
  dirty: boolean
  wholeFile: boolean
}

export interface Cursor {
  line: number
  col: number
  selected: number
  eol: 'LF' | 'CRLF'
}

interface SearchState {
  query: string
  regex: boolean
  caseSensitive: boolean
  glob: string
  results: SearchMatch[]
  busy: boolean
  error?: string
  done?: string
}

interface CodeState {
  projectId?: string
  tabs: Tab[]
  active?: string
  recent: string[]
  reveal?: Reveal
  cursor?: Cursor
  agentRequest?: AgentRequest
  panelOpen: boolean
  panelHeight: number
  search: SearchState
  load: (projectId: string) => void
  openFile: (path: string, at?: Omit<Reveal, 'path'>) => void
  openDiff: (path: string, staged: boolean) => void
  openCommitDiff: (hash: string, file: Pick<CommitFile, 'path' | 'from'>) => void
  openHistory: () => void
  openReview: () => void
  reviewScope: ReviewScope
  reviewRange?: ReviewRange
  reviewIn: (scope: ReviewScope, range?: ReviewRange) => void
  activate: (id: string) => void
  close: (id: string) => Tab | undefined
  closed: Tab[]
  reopenClosed: () => void
  patch: (id: string, patch: Partial<Tab>) => void
  setDirty: (projectId: string, path: string, dirty: boolean) => void
  set: (patch: Partial<CodeState>) => void
  setSearch: (patch: Partial<SearchState>) => void
}

export const fileTabId = (path: string) => `f:${path}`
export const diffTabId = (path: string, staged: boolean) => `d:${staged ? 1 : 0}:${path}`
export const commitTabId = (hash: string, path: string) => `c:${hash}:${path}`
const HISTORY = 'history'
const REVIEW = 'review'
const REVIEW_SCOPE = 'skribly.review.scope'

const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}

const savedReviewScope = (): ReviewScope => {
  try {
    return reviewScope(localStorage.getItem(REVIEW_SCOPE))
  } catch {
    return 'uncommitted'
  }
}

type SavedTab =
  | { k: 'f'; p: string; v?: boolean }
  | { k: 'd'; p: string; s: boolean }
  | { k: 'c'; h: string; p: string; o?: string }
  | { k: 'h' }
  | { k: 'r' }

function persist(s: CodeState) {
  if (!s.projectId) return
  const tabs: SavedTab[] = s.tabs.map((t) =>
    t.kind === 'file'
      ? { k: 'f', p: t.path, ...(t.preview ? { v: true } : {}) }
      : t.kind === 'diff'
        ? { k: 'd', p: t.path, s: t.staged }
        : t.kind === 'commit'
          ? { k: 'c', h: t.hash, p: t.path, ...(t.from ? { o: t.from } : {}) }
          : t.kind === 'review'
            ? { k: 'r' }
            : { k: 'h' }
  )
  write(`skribly.code.tabs.${s.projectId}`, { tabs, active: s.active })
  write(`skribly.code.recent.${s.projectId}`, s.recent.slice(0, 50))
}

const fileTab = (path: string, preview?: boolean): Tab => ({
  kind: 'file',
  id: fileTabId(path),
  path,
  language: 'plaintext',
  loaded: false,
  dirty: false,
  ...(preview ? { preview: true } : {})
})

export const useCode = create<CodeState>((set, get) => {
  const update = (patch: Partial<CodeState>) => {
    set(patch)
    persist(get())
  }
  const insert = (tab: Tab) => {
    const { tabs, active } = get()
    if (tabs.some((t) => t.id === tab.id)) return tabs
    const at = tabs.findIndex((t) => t.id === active)
    const next = [...tabs]
    next.splice(at < 0 ? next.length : at + 1, 0, tab)
    return next
  }
  return {
    tabs: [],
    closed: [],
    recent: [],
    panelOpen: read('skribly.code.panel', false),
    panelHeight: read('skribly.code.panelHeight', 260),
    reviewScope: savedReviewScope(),
    search: { query: '', regex: false, caseSensitive: false, glob: '', results: [], busy: false },
    load: (projectId) => {
      if (get().projectId === projectId) return
      const saved = read<{ tabs: SavedTab[]; active?: string }>(`skribly.code.tabs.${projectId}`, { tabs: [] })
      const tabs: Tab[] = (saved.tabs || []).map((t) =>
        t.k === 'f'
          ? fileTab(t.p, t.v)
          : t.k === 'd'
            ? { kind: 'diff', id: diffTabId(t.p, t.s), path: t.p, staged: t.s }
            : t.k === 'c'
              ? { kind: 'commit', id: commitTabId(t.h, t.p), hash: t.h, path: t.p, from: t.o }
              : t.k === 'r'
                ? { kind: 'review', id: REVIEW }
                : { kind: 'history', id: HISTORY }
      )
      set({
        projectId,
        tabs,
        closed: get().projectId === projectId ? get().closed : [],
        active: tabs.some((t) => t.id === saved.active) ? saved.active : tabs[0]?.id,
        recent: read(`skribly.code.recent.${projectId}`, [] as string[]),
        reveal: undefined,
        cursor: undefined,
        agentRequest: undefined,
        reviewRange: undefined,
        search: { ...get().search, results: [], done: undefined, error: undefined }
      })
    },
    openFile: (path, at) => {
      const id = fileTabId(path)
      const alreadyOpen = get().tabs.some((t) => t.id === id)
      const preview =
        markdownPreviewOnOpen(path, alreadyOpen, Boolean(at)) ||
        htmlPreviewOnOpen(path, alreadyOpen, Boolean(at)) ||
        filePreviewOnOpen(path, alreadyOpen, Boolean(at))
      update({
        tabs: insert(fileTab(path, preview)),
        active: id,
        recent: [path, ...get().recent.filter((p) => p !== path)].slice(0, 50),
        reveal: at ? { path, ...at } : get().reveal
      })
    },
    openDiff: (path, staged) => {
      const id = diffTabId(path, staged)
      const tabs: Tab[] = []
      for (const t of insert({ kind: 'diff', id, path, staged })) {
        tabs.push(t.id === id && t.kind === 'diff' ? { ...t, data: undefined } : t)
      }
      update({ tabs, active: id })
    },
    openCommitDiff: (hash, { path, from }) => {
      const id = commitTabId(hash, path)
      update({ tabs: insert({ kind: 'commit', id, hash, path, from }), active: id })
    },
    openHistory: () => update({ tabs: insert({ kind: 'history', id: HISTORY }), active: HISTORY }),
    openReview: () => update({ tabs: insert({ kind: 'review', id: REVIEW }), active: REVIEW }),
    reviewIn: (scope, range) => {
      try {
        localStorage.setItem(REVIEW_SCOPE, scope)
      } catch {}
      set({ reviewScope: scope, ...(range ? { reviewRange: range } : {}) })
    },
    activate: (id) => update({ active: id }),
    reopenClosed: () => {
      const closed = [...get().closed]
      let tab = closed.pop()
      while (tab && get().tabs.some((t) => t.id === tab?.id)) tab = closed.pop()
      set({ closed })
      if (!tab) return
      const s = get()
      if (tab.kind === 'file') s.openFile(tab.path)
      else if (tab.kind === 'diff') s.openDiff(tab.path, tab.staged)
      else if (tab.kind === 'commit') s.openCommitDiff(tab.hash, tab)
      else if (tab.kind === 'history') s.openHistory()
      else s.openReview()
    },
    close: (id) => {
      const { tabs, active } = get()
      const at = tabs.findIndex((t) => t.id === id)
      if (at < 0) return undefined
      set({ closed: pushClosed(get().closed, tabs[at]) })
      const next = tabs.filter((t) => t.id !== id)
      update({ tabs: next, active: active === id ? (next[at] || next[at - 1])?.id : active })
      return tabs[at]
    },
    patch: (id, patch) => {
      const tabs: Tab[] = []
      for (const t of get().tabs) {
        if (t.id === id) tabs.push({ ...t, ...patch } as Tab)
        else tabs.push(t)
      }
      set({ tabs })
    },
    setDirty: (projectId, path, dirty) => {
      if (get().projectId !== projectId) return
      const id = fileTabId(path)
      const tab = get().tabs.find((t) => t.id === id)
      if (tab?.kind === 'file' && tab.dirty !== dirty) get().patch(id, { dirty })
    },
    set: (patch) => {
      set(patch)
      if ('panelOpen' in patch) write('skribly.code.panel', get().panelOpen)
      if ('panelHeight' in patch) write('skribly.code.panelHeight', get().panelHeight)
    },
    setSearch: (patch) => set({ search: { ...get().search, ...patch } })
  }
})
