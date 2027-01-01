/*
 * This component provides project file browsing, search, editing, and code actions.
 * The renderer uses it as the workspace for inspecting files and sending code context to agents.
 *
 * Code and git: an editor built for work with agents, with tabs, quick open, file search, a terminal in the
 * bottom panel, sending selected code to agents and a live preview of files that agents change. View
 * shortcuts are caught in the capture phase, before they reach Monaco or the terminal. Outside macOS Ctrl+P
 * and Ctrl+G belong to the shell in the terminal. Cmd/Ctrl+W closes a tab only with focus in the editor
 * area; elsewhere it stays the window shortcut. The side panel has a draggable edge and its width is
 * remembered between runs.
 */

import {
  FileCode2,
  FileSearch,
  Folder,
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
  GitPullRequest,
  History,
  RefreshCw,
  Search,
  SquareTerminal
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FileNode, GitCommit, GitFile, GitStatus, SearchMatch } from '@shared/types'
import { AgentSend } from '../components/code/AgentSend'
import { BottomPanel } from '../components/code/BottomPanel'
import { ChangesPanel } from '../components/code/ChangesPanel'
import { CommitFiles } from '../components/code/CommitFiles'
import { PullRequestsPanel } from '../components/code/PullRequestsPanel'
import { Confirm, type ConfirmSpec } from '../components/code/Confirm'
import { EditorArea, saveFileTab } from '../components/code/EditorArea'
import { FileTree, type TreeMenuItem } from '../components/code/FileTree'
import { commitPoint, NOW } from '@shared/compare-range'
import { absolutePath } from '@shared/file-paths'
import { flattenTree } from '../components/code/fuzzy'
import { disposeModel, getEditor } from '../components/code/models'
import { QuickOpen } from '../components/code/QuickOpen'
import { SearchPanel } from '../components/code/SearchPanel'
import { useNotes } from '../components/code/notes'
import { diffTabId, useCode } from '../components/code/store'
import { Empty } from '../components/ui'
import { Segmented } from '@skribly/ui/navigation'
import { api, isDemo, isMac } from '../lib/api'
import { formatShortcut } from '../lib/shortcuts'
import { ago } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { Button, IconButton, ToggleButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'

type Side = 'files' | 'search' | 'changes' | 'history' | 'pulls'

const copyText = (text: string): void => void navigator.clipboard.writeText(text).catch(() => undefined)

export default function Code() {
  const { projectId, projects } = useApp()
  const project = projects.find((p) => p.id === projectId)
  const tabs = useCode((s) => s.tabs)
  const active = useCode((s) => s.active)
  const recent = useCode((s) => s.recent)
  const panelOpen = useCode((s) => s.panelOpen)
  const agentRequest = useCode((s) => s.agentRequest)
  const loadCode = useCode((s) => s.load)
  const openFile = useCode((s) => s.openFile)
  const openDiff = useCode((s) => s.openDiff)
  const openHistory = useCode((s) => s.openHistory)
  const setCode = useCode((s) => s.set)
  const [side, setSide] = useState<Side>('changes')
  const [tree, setTree] = useState<FileNode[]>([])
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [status, setStatus] = useState<GitStatus>()
  const [log, setLog] = useState<GitCommit[]>([])
  const [picked, setPicked] = useState<{ projectId?: string; commit: GitCommit }>()
  const selectedCommit = picked && picked.projectId === projectId ? picked.commit : undefined
  const [quick, setQuick] = useState(false)
  const [searchNonce, setSearchNonce] = useState(0)
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null)
  const area = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (projectId) {
      loadCode(projectId)
      void useNotes
        .getState()
        .load(projectId)
        .catch(() => undefined)
    }
  }, [projectId, loadCode])

  const refresh = useCallback((): Promise<void> => {
    if (!projectId) return Promise.resolve()
    return Promise.all([api.gitStatus(projectId), api.filesTree(projectId)]).then(([st, files]) => {
      setStatus(st)
      setTree(files)
      return st.isRepo ? api.gitLog(projectId, 300).then(setLog) : undefined
    })
  }, [projectId])

  useEffect(() => {
    void refresh().catch(() => undefined)
    const timer = setInterval(() => document.hasFocus() && void refresh().catch(() => undefined), 8000)
    return () => clearInterval(timer)
  }, [refresh])

  const [sideWidth, setSideWidth] = useState(() => {
    try {
      return Math.min(720, Math.max(240, Number(localStorage.getItem('skribly.code.side')) || 340))
    } catch {
      return 340
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem('skribly.code.side', String(sideWidth))
    } catch {}
  }, [sideWidth])
  const files = useMemo(() => flattenTree(tree), [tree])
  const activeTab = tabs.find((t) => t.id === active)

  const closeTab = useCallback(
    (id: string) => {
      const { tabs: openTabs, close } = useCode.getState()
      const t = openTabs.find((x) => x.id === id)
      if (!t || !projectId) return
      const doClose = () => {
        close(id)
        if (t.kind === 'file') disposeModel(projectId, t.path)
      }
      if (t.kind === 'file' && t.dirty) {
        setConfirm({
          title: 'Niezapisane zmiany',
          text: (
            <>
              Plik <code>{t.path}</code> ma niezapisane zmiany. Zamknąć kartę i je porzucić?
            </>
          ),
          action: 'Zamknij bez zapisu',
          danger: true,
          run: doClose
        })
      } else doClose()
    },
    [projectId]
  )

  const discard = useCallback(
    (list: GitFile[]) => {
      if (!projectId || !list.length) return
      const removed = list.filter((f) => f.kind === 'untracked')
      const restored = list.filter((f) => f.kind !== 'untracked')
      setConfirm({
        title: list.length === 1 ? 'Odrzucić zmiany?' : `Odrzucić zmiany w ${list.length} plikach?`,
        text: (
          <div className="col" style={{ gap: 6 }}>
            {restored.length > 0 && (
              <span>
                Przywrócę stan z indeksu:{' '}
                {restored.slice(0, 6).map((f) => (
                  <code key={f.path} style={{ marginInlineEnd: 6 }}>
                    {f.path}
                  </code>
                ))}
                {restored.length > 6 && `i ${restored.length - 6} więcej`}
              </span>
            )}
            {removed.length > 0 && (
              <span style={{ color: 'var(--danger)' }}>
                Usunę nowe pliki z dysku:{' '}
                {removed.slice(0, 6).map((f) => (
                  <code key={f.path} style={{ marginInlineEnd: 6 }}>
                    {f.path}
                  </code>
                ))}
                {removed.length > 6 && `i ${removed.length - 6} więcej`}
              </span>
            )}
            <span className="muted">Tego nie da się cofnąć.</span>
          </div>
        ),
        action: 'Odrzuć zmiany',
        danger: true,
        run: () =>
          void attempt(
            async () => {
              await api.gitDiscard(
                projectId,
                list.map((f) => f.path)
              )
              const { tabs: openTabs } = useCode.getState()
              for (const f of list)
                if (openTabs.some((t) => t.id === diffTabId(f.path, false)))
                  useCode.getState().close(diffTabId(f.path, false))
              await refresh()
            },
            list.length === 1 ? 'Odrzucono zmiany.' : `Odrzucono zmiany w ${list.length} plikach.`
          )
      })
    },
    [projectId, refresh]
  )

  const openMatch = (m: SearchMatch) => openFile(m.file, { line: m.line, col: m.col, len: m.len })
  const revealDir = (dir: string) => {
    setSide('files')
    setOpen((s) => {
      const n = new Set(s)
      const parts = dir.split('/')
      for (let i = 1; i <= parts.length; i++) n.add(parts.slice(0, i).join('/'))
      return n
    })
    setTimeout(
      () =>
        document
          .querySelector<HTMLElement>(`.tree-row[data-path="${CSS.escape(dir)}"]`)
          ?.scrollIntoView({ block: 'center' }),
      50
    )
  }
  const openChange = (f: GitFile) => {
    if (f.path.endsWith('/')) revealDir(f.path.slice(0, -1))
    else if (f.kind === 'untracked') openFile(f.path)
    else openDiff(f.path, f.staged)
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('.overlay')) return
      const target = e.target as HTMLElement | null
      const inTerm = !!target?.closest?.('.term-host')
      const cmd = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
      const k = e.key.toLowerCase()
      const stop = () => (e.preventDefault(), e.stopPropagation())
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Backquote')
        return (stop(), useCode.getState().set({ panelOpen: !useCode.getState().panelOpen }))
      if (inTerm && !isMac) return
      if (cmd && !e.shiftKey && !e.altKey && k === 'p') return (stop(), setQuick(true))
      if (cmd && e.shiftKey && !e.altKey && (k === 'f' || e.code === 'KeyF') && !inTerm)
        return (stop(), setSide('search'), setSearchNonce((n) => n + 1))
      const { tabs: openTabs, active: activeId } = useCode.getState()
      const tab = openTabs.find((t) => t.id === activeId)
      if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && k === 'g' && !inTerm && tab?.kind === 'file') {
        const editor = getEditor()
        if (editor?.getModel())
          return (stop(), editor.focus(), editor.trigger('keyboard', 'editor.action.gotoLine', null))
      }
      if (cmd && !e.shiftKey && !e.altKey && k === 's' && !inTerm && tab?.kind === 'file' && projectId)
        return (stop(), void attempt(() => saveFileTab(projectId, tab.path)))
      if (cmd && !e.shiftKey && !e.altKey && k === 'w' && tab && target && area.current?.contains(target))
        return (stop(), closeTab(tab.id))
      if (cmd && e.shiftKey && !e.altKey && k === 't' && !inTerm) return (stop(), useCode.getState().reopenClosed())
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [projectId, closeTab])

  if (!project || !projectId)
    return (
      <div className="view">
        <Empty
          icon={<FileCode2 />}
          title="Wybierz projekt"
          text="Kod, zmiany i historia dotyczą projektu wybranego na górnym pasku."
        >
          <Button
            onPress={() =>
              void attempt(async () => {
                const p = await api.projectAdd()
                if (p) {
                  await useApp.getState().refreshProjects()
                  useApp.getState().setProject(p.id)
                }
              })
            }
          >
            Dodaj projekt…
          </Button>
          <Button variant="outline" onPress={() => useApp.getState().set({ cloneOpen: true })}>
            Sklonuj z linku…
          </Button>
        </Empty>
      </div>
    )

  const toggleDir = (p: string) =>
    setOpen((s) => {
      const n = new Set(s)
      if (n.has(p)) n.delete(p)
      else n.add(p)
      return n
    })

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const start = sideWidth
    const move = (ev: MouseEvent) => setSideWidth(Math.min(720, Math.max(240, start + ev.clientX - startX)))
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      document.body.classList.remove('resizing')
    }
    document.body.classList.add('resizing')
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  return (
    <div className="view flush">
      <div className="split code-split" style={{ '--code-side': `${sideWidth}px` } as React.CSSProperties}>
        <div className="pane side" style={{ display: 'flex', flexDirection: 'column', position: 'relative' }}>
          <div
            className="side-resizer"
            role="presentation"
            title="Przeciągnij, żeby zmienić szerokość (dwuklik przywraca)"
            onMouseDown={startResize}
            onDoubleClick={() => setSideWidth(320)}
          />
          <div className="pane-head" style={{ gap: 6, padding: '8px 10px' }}>
            <Segmented<Side>
              label="Panel boczny"
              size="sm"
              value={side}
              onChange={(v) => {
                setSide(v)
                if (v === 'history') openHistory()
                if (v === 'search') setSearchNonce((n) => n + 1)
              }}
              options={[
                {
                  value: 'changes',
                  label: (
                    <span title="Zmiany i commit">
                      <GitCommitHorizontal /> {status?.files.length || ''}
                    </span>
                  )
                },
                {
                  value: 'files',
                  label: (
                    <span title="Pliki">
                      <Folder />
                    </span>
                  )
                },
                {
                  value: 'search',
                  label: (
                    <span title={`Szukaj w plikach (${formatShortcut('mod+shift+f')})`}>
                      <Search />
                    </span>
                  )
                },
                {
                  value: 'history',
                  label: (
                    <span title="Historia">
                      <History />
                    </span>
                  )
                },
                {
                  value: 'pulls',
                  label: (
                    <span title="Pull requesty">
                      <GitPullRequest />
                    </span>
                  )
                }
              ]}
            />
            <span className="grow" />
            <IconButton
              label={`Szybkie otwieranie (${formatShortcut('mod+p')})`}
              size="sm"

              onPress={() => setQuick(true)}
            >
              <FileSearch />
            </IconButton>
            <Tooltip content="Terminal (⌃`)">
              <ToggleButton
                variant="ghost"
                size="sm"
                className="icon-toggle"
                aria-label="Terminal (⌃`)"
                isSelected={panelOpen}
                onChange={(v) => setCode({ panelOpen: v })}
              >
                <SquareTerminal />
              </ToggleButton>
            </Tooltip>
            <IconButton label="Odśwież" size="sm" onPress={() => void refresh()}>
              <RefreshCw />
            </IconButton>
          </div>

          {side === 'files' && (
            <div className="tree pane" style={{ flex: 1 }} role="tree" aria-label="Pliki projektu">
              <FileTree
                nodes={tree}
                onDragFile={
                  projectId && !isDemo && window.skribly?.dragFile
                    ? (file) => window.skribly?.dragFile?.(projectId, file)
                    : undefined
                }
                open={open}
                active={activeTab?.kind === 'file' ? activeTab.path : undefined}
                onOpen={(p) => openFile(p)}
                toggle={toggleDir}
                menuItems={(node): TreeMenuItem[] => {
                  const full = absolutePath(project?.path ?? '', node.path)
                  return [
                    ...(!node.dir ? [{ label: 'Otwórz', run: () => openFile(node.path) }] : []),
                    { label: 'Kopiuj ścieżkę', run: () => copyText(node.path) },
                    { label: 'Kopiuj pełną ścieżkę', run: () => copyText(full) },
                    ...(!node.dir && !isDemo
                      ? [
                          {
                            label: 'Zapisz jako…',
                            run: () => void attempt(() => api.fileSaveAs(projectId ?? '', node.path))
                          }
                        ]
                      : []),
                    ...(isDemo ? [] : [{ label: 'Pokaż w folderze', run: () => void api.revealPath(full) }])
                  ]
                }}
              />
            </div>
          )}

          {side === 'search' && <SearchPanel projectId={projectId} focusNonce={searchNonce} onOpen={openMatch} />}

          {(side === 'changes' || side === 'history') && status && !status.isRepo && (
            <Empty
              icon={<GitBranch />}
              title="To nie jest repozytorium git"
              text="Zainicjuj repozytorium w terminalu (git init), żeby śledzić zmiany i robić commity."
            />
          )}

          {side === 'changes' && status?.isRepo && (
            <ChangesPanel
              projectId={projectId}
              status={status}
              activeDiff={activeTab?.kind === 'diff' ? { path: activeTab.path, staged: activeTab.staged } : undefined}
              refresh={refresh}
              onOpen={openChange}
              onDiscard={discard}
            />
          )}

          {side === 'pulls' && projectId && <PullRequestsPanel projectId={projectId} />}

          {side === 'history' && status?.isRepo && (
            <div className="pane" style={{ flex: 1, padding: 12 }}>
              {selectedCommit ? (
                <div className="col">
                  <h3 style={{ lineHeight: 1.35 }}>{selectedCommit.subject}</h3>
                  <code className="muted">{selectedCommit.hash.slice(0, 12)}</code>
                  <div className="small">
                    {selectedCommit.author} · {ago(selectedCommit.date)}
                  </div>
                  <div className="row wrap">
                    {selectedCommit.refs.map((r) => (
                      <span key={r} className="ref">
                        {r}
                      </span>
                    ))}
                  </div>
                  <div className="small muted">
                    Rodzice: {selectedCommit.parents.map((p) => p.slice(0, 8)).join(', ') || '—'}
                  </div>
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      onPress={() => {
                        useCode.getState().reviewIn('range', { from: commitPoint(selectedCommit.hash), to: NOW })
                        useCode.getState().openReview()
                      }}
                    >
                      <GitCompareArrows /> Porównaj z innym punktem
                    </Button>
                  </div>
                  {projectId && <CommitFiles projectId={projectId} hash={selectedCommit.hash} />}
                </div>
              ) : (
                <p className="muted small">
                  Kliknij commit w grafie, żeby zobaczyć szczegóły. Graf pokazuje wszystkie gałęzie (lokalne i zdalne).
                </p>
              )}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
          <div ref={area} style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <EditorArea
              project={project}
              log={log}
              selectedCommit={selectedCommit}
              onSelectCommit={(c) => (setPicked({ projectId, commit: c }), setSide('history'))}
              onRevealDir={revealDir}
              onStage={(path, add) =>
                attempt(async () => (await api.gitStage(projectId, [path], add), await refresh()))
              }
              onDiscard={(path) => {
                const f = status?.files.find((x) => x.path === path && !x.staged)
                discard([f || { path, index: '.', worktree: 'M', staged: false, kind: 'modified' }])
              }}
              onCloseTab={closeTab}
            />
          </div>
          {panelOpen && <BottomPanel project={project} />}
        </div>
      </div>
      {quick && (
        <QuickOpen
          files={files}
          recent={recent}
          onClose={() => setQuick(false)}
          onOpen={(p, line, col) => openFile(p, line ? { line, col } : undefined)}
        />
      )}
      {agentRequest && <AgentSend request={agentRequest} onClose={() => setCode({ agentRequest: undefined })} />}
      {confirm && <Confirm spec={confirm} onClose={() => setConfirm(null)} />}
    </div>
  )
}
