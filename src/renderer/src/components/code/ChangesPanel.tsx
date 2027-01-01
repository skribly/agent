/*
 * Displays Git changes and actions for staging, committing, branching, and synchronizing.
 * It is used by the code view to review worktree status, browse issues and create pull requests. A project that
 * spans several repositories has a picker, and its changes are grouped by repository.
 */

import {
  ArrowDownToLine,
  ArrowUpFromLine,
  GitBranch,
  ListChecks,
  Minus,
  Plus,
  ShieldCheck,
  Sparkles,
  Undo2,
  Wand2
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { AgentId, CommitProposal, GitFile, GitStatus } from '@shared/types'
import type { ProjectRepo } from '@shared/project-repos'
import { api } from '../../lib/api'
import { formatShortcut } from '../../lib/shortcuts'
import { attempt, useApp } from '../../store/app'
import { focusOnMount, Modal, onActivate, RefInput, Spinner } from '../ui'
import { PullRequest } from './PullRequest'
import { IssuesPanel } from './IssuesPanel'
import { useCode } from './store'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'

const nameOf = (file: string) => file.slice(file.lastIndexOf('/', file.length - 2) + 1)

const LETTER: Record<GitFile['kind'], string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U',
  conflict: '!'
}

function BranchModal({ projectId, onClose, onDone }: { projectId: string; onClose: () => void; onDone: () => void }) {
  const [data, setData] = useState<{ current: string; local: string[]; remote: string[] }>()
  const [name, setName] = useState('')
  useEffect(() => {
    void api.gitBranches(projectId).then(setData)
  }, [projectId])
  const go = (branch: string, create = false) =>
    attempt(async () => {
      await api.gitCheckout(projectId, branch, create)
      onDone()
      onClose()
    }, `Gałąź: ${branch}`)
  return (
    <Modal title="Gałęzie" onClose={onClose}>
      <div className="row">
        <RefInput
          className="grow"
          placeholder="Nowa gałąź, np. feature/PROJ-12-wyszukiwarka"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && name.trim() && void go(name.trim(), true)}
          ref={focusOnMount}
        />
        <Button isDisabled={!name.trim()} onPress={() => void go(name.trim(), true)}>
          <Plus /> Utwórz
        </Button>
      </div>
      {!data ? (
        <Spinner />
      ) : (
        <div className="list" style={{ maxHeight: 360, overflow: 'auto' }}>
          {data.local.map((b) => (
            <div
              key={b}
              className={`list-item ${b === data.current ? 'active' : ''}`}
              role="treeitem"
              aria-selected={b === data.current}
              tabIndex={0}
              onClick={() => b !== data.current && void go(b)}
              onKeyDown={onActivate(() => b !== data.current && void go(b))}
            >
              <GitBranch size={14} /> <span className="grow ellipsis">{b}</span>{' '}
              {b === data.current && <span className="badge accent">bieżąca</span>}
            </div>
          ))}
          {data.remote
            .filter((r) => !data.local.includes(r.replace(/^[^/]+\//, '')))
            .map((b) => (
              <div
                key={b}
                className="list-item"
                role="treeitem"
                aria-selected={false}
                tabIndex={0}
                onClick={() => void go(b.replace(/^[^/]+\//, ''))}
                onKeyDown={onActivate(() => void go(b.replace(/^[^/]+\//, '')))}
              >
                <GitBranch size={14} color="var(--info)" /> <span className="grow ellipsis muted">{b}</span>
              </div>
            ))}
        </div>
      )}
    </Modal>
  )
}

export function ChangesPanel({
  projectId,
  status,
  activeDiff,
  refresh,
  onOpen,
  onDiscard
}: {
  projectId: string
  status: GitStatus
  activeDiff?: { path: string; staged: boolean }
  refresh: () => Promise<void>
  onOpen: (f: GitFile) => void
  onDiscard: (files: GitFile[]) => void
}) {
  const { settings, agents } = useApp()
  const [message, setMessage] = useState('')
  const [proposal, setProposal] = useState<CommitProposal>()
  const [busy, setBusy] = useState('')
  const [branches, setBranches] = useState(false)
  const [pushed, setPushed] = useState(0)
  const [repos, setRepos] = useState<ProjectRepo[]>([])
  const [selectedRepo, setSelectedRepo] = useState('.')
  const staged = useMemo(() => status.files.filter((f) => f.staged), [status])
  const unstaged = useMemo(() => status.files.filter((f) => !f.staged), [status])

  const [seenProject, setSeenProject] = useState(projectId)
  if (seenProject !== projectId) {
    setSeenProject(projectId)
    setMessage('')
    setProposal(undefined)
    setRepos([])
    setSelectedRepo('.')
  }

  useEffect(() => {
    let alive = true
    void api
      .projectRepos(projectId)
      .then((state) => {
        if (!alive) return undefined
        setRepos(state.repos)
        setSelectedRepo(state.selected)
        return undefined
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [projectId])

  const stage = (files: string[], add: boolean) =>
    attempt(async () => (await api.gitStage(projectId, files, add), await refresh()))
  const propose = () =>
    attempt(async () => {
      setBusy('propose')
      try {
        const p = await api.commitPropose(projectId)
        setProposal(p)
        setMessage(p.message)
      } finally {
        setBusy('')
      }
    })
  const refine = () => {
    const agent = (
      agents.find((a) => a.installed && a.headless && a.id === settings?.defaultAgent) ||
      agents.find((a) => a.installed && a.headless)
    )?.id as AgentId | undefined
    if (!agent)
      return useApp
        .getState()
        .toast('error', 'Brak agenta z trybem bez interfejsu (Claude Code, Codex, Cursor, Gemini…).')
    return attempt(async () => {
      setBusy('refine')
      try {
        setMessage(await api.commitRefine(projectId, agent, message || proposal?.message || ''))
      } finally {
        setBusy('')
      }
    }, 'Agent dopracował wiadomość — sprawdź ją przed commitem.')
  }
  const commit = (all: boolean) =>
    attempt(async () => {
      if (all)
        await api.gitStage(
          projectId,
          unstaged.map((f) => f.path),
          true
        )
      const r = await api.gitCommit(projectId, message)
      setMessage('')
      setProposal(undefined)
      await refresh()
      return r
    }, 'Zapisano commit — bez stopek Co-Authored-By.')
  const sync = (dir: 'push' | 'pull') =>
    attempt(
      async () => {
        setBusy(dir)
        try {
          await (dir === 'push' ? api.gitPush(projectId) : api.gitPull(projectId))
          await refresh()
          if (dir === 'push') setPushed((n) => n + 1)
        } finally {
          setBusy('')
        }
      },
      dir === 'push' ? 'Wypchnięto zmiany.' : 'Pobrano zmiany.'
    )

  const fileRow = (f: GitFile) => (
    <div
      key={`${f.staged}:${f.path}`}
      className={`git-file ${activeDiff?.path === f.path && activeDiff.staged === f.staged ? 'active' : ''}`}
      title={f.path}
    >
      <button type="button" className="git-file-open" onClick={() => onOpen(f)}>
        <span className={`letter k-${f.kind}`}>{LETTER[f.kind]}</span>
        <span className="ellipsis grow">
          {nameOf(f.path)}{' '}
          <span className="muted tiny">{f.path.slice(0, -nameOf(f.path).length).replace(/\/$/, '')}</span>
        </span>
      </button>
      <span className="actions">
        {!f.staged && f.kind !== 'conflict' && !f.path.endsWith('/') && (
          <IconButton
            label={f.kind === 'untracked' ? 'Usuń nowy plik' : 'Odrzuć zmiany'}
            size="sm"

            onPress={() => onDiscard([f])}
          >
            <Undo2 />
          </IconButton>
        )}
        <IconButton
          label={f.staged ? 'Wycofaj z indeksu' : 'Dodaj do indeksu'}
          size="sm"

          onPress={() => void stage([f.path], !f.staged)}
        >
          {f.staged ? <Minus /> : <Plus />}
        </IconButton>
      </span>
    </div>
  )

  return (
    <div className="pane" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
      <div className="commit-box" data-tour="commit">
        <div className="row">
          <Tooltip content="Zmień gałąź">
            <Button
              variant="outline"
              size="sm"
              className="grow"
              onPress={() => setBranches(true)}

              style={{ justifyContent: 'flex-start' }}
            >
              <GitBranch /> <span className="ellipsis">{status.branch}</span>
            </Button>
          </Tooltip>
          <IconButton
            label={`Pobierz (pull --ff-only)${status.behind ? ` · ${status.behind} do pobrania` : ''}`}
            variant="outline"
            size="sm"

            isDisabled={!!busy}
            onPress={() => void sync('pull')}
          >
            {busy === 'pull' ? <Spinner /> : <ArrowDownToLine />}
          </IconButton>
          <Tooltip content="Wypchnij">
            <Button variant="outline" size="sm" isDisabled={!!busy} onPress={() => void sync('push')}>
              {busy === 'push' ? <Spinner /> : <ArrowUpFromLine />} {status.ahead || ''}
            </Button>
          </Tooltip>
        </div>
        {repos.length > 1 ? (
          <div className="row wrap" style={{ gap: 6 }}>
            <span className="small muted">Repozytorium</span>
            {repos.map((repo) => (
              <Button
                key={repo.path}
                size="sm"
                variant={selectedRepo === repo.path ? 'primary' : 'outline'}
                onPress={() =>
                  void attempt(async () => {
                    const state = await api.projectSelectRepo(projectId, repo.path)
                    setRepos(state.repos)
                    setSelectedRepo(state.selected)
                    await refresh()
                  })
                }
              >
                {repo.name}
              </Button>
            ))}
          </div>
        ) : null}
        <PullRequest projectId={projectId} status={status} pushed={pushed} />
        <IssuesPanel projectId={projectId} />
        <Button variant="outline" size="sm" onPress={() => useCode.getState().openReview()}>
          <ListChecks /> Przegląd zmian
        </Button>
        <textarea
          className="sk-textarea"
          placeholder={`Wiadomość commita (${formatShortcut('mod+enter')} zapisuje)`}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) =>
            (e.metaKey || e.ctrlKey) && e.key === 'Enter' && message.trim() && void commit(!staged.length)
          }
        />
        <div className="row wrap">
          <Tooltip content="Na podstawie zmian, nazwy gałęzi i stylu historii — bez modelu językowego">
            <Button
              variant="outline"
              size="sm"
              onPress={() => void propose()}
              isDisabled={!!busy || !status.files.length}
            >
              {busy === 'propose' ? <Spinner /> : <Wand2 />} Zaproponuj
            </Button>
          </Tooltip>
          <Tooltip content="Agent czyta zasady commitów z repozytorium, ostatnie commity i zindeksowany diff, po czym proponuje wiadomość do sprawdzenia">
            <Button variant="outline" size="sm" onPress={() => void refine()} isDisabled={!!busy || !staged.length}>
              {busy === 'refine' ? <Spinner /> : <Sparkles />} Agent
            </Button>
          </Tooltip>
          <span className="grow" />
          <Button
            size="sm"
            isDisabled={!message.trim() || !status.files.length}
            onPress={() => void commit(!staged.length)}
          >
            {staged.length ? 'Commit' : 'Wszystko + commit'}
          </Button>
        </div>
        {proposal && (
          <div className="reasons">
            <span>
              Szablon: <code>{proposal.template}</code> (
              {proposal.templateSource === 'project'
                ? 'z projektu'
                : proposal.templateSource === 'history'
                  ? 'wykryty z historii'
                  : 'domyślny'}
              )
            </span>
            {proposal.reasons.map((r) => (
              <span key={r}>• {r}</span>
            ))}
            {proposal.alternatives.length > 0 && (
              <div className="row wrap" style={{ gap: 4, marginTop: 4 }}>
                {proposal.alternatives.map((a) => (
                  <Tooltip key={a} content="Użyj tej wiadomości">
                    <Button
                      variant="ghost"
                      size="sm"
                      style={{
                        height: 'auto',
                        padding: '3px 6px',
                        whiteSpace: 'normal',
                        textAlign: 'start',
                        fontWeight: 500
                      }}

                      onPress={() => setMessage(a)}
                    >
                      {a}
                    </Button>
                  </Tooltip>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {staged.length > 0 && (
        <>
          <div className="pane-head" style={{ minHeight: 30, border: 0 }}>
            <span className="grow">
              Zindeksowane ({staged.length})
              {repos.length > 1 ? ` · ${repos.find((r) => r.path === selectedRepo)?.name || ''}` : ''}
            </span>
            <IconButton
              label="Wycofaj wszystko"
              size="sm"

              onPress={() =>
                void stage(
                  staged.map((f) => f.path),
                  false
                )
              }
            >
              <Minus />
            </IconButton>
          </div>
          {staged.map(fileRow)}
        </>
      )}
      <div className="pane-head" style={{ minHeight: 30, border: 0 }}>
        <span className="grow">Zmiany ({unstaged.length})</span>
        {unstaged.length > 0 && (
          <>
            <IconButton
              label="Odrzuć wszystkie zmiany robocze"
              size="sm"

              onPress={() => onDiscard(unstaged.filter((f) => f.kind !== 'conflict' && !f.path.endsWith('/')))}
            >
              <Undo2 />
            </IconButton>
            <IconButton
              label="Dodaj wszystko"
              size="sm"

              onPress={() =>
                void stage(
                  unstaged.map((f) => f.path),
                  true
                )
              }
            >
              <Plus />
            </IconButton>
          </>
        )}
      </div>
      {unstaged.map(fileRow)}
      {!status.files.length && (
        <div className="muted small" style={{ padding: '4px 12px' }}>
          Drzewo robocze czyste.
        </div>
      )}
      <div style={{ marginTop: 'auto', padding: 10 }}>
        <Tooltip content="Hook commit-msg usuwa stopki Co-Authored-By i „Generated with” dopisywane przez agentów — także przy commitach z terminala">
          <Button
            variant="ghost"
            size="sm"
            onPress={() =>
              void attempt(() => api.commitHookInstall(projectId).then((m) => useApp.getState().toast('ok', m)))
            }
          >
            <ShieldCheck /> Hook bez stopek AI
          </Button>
        </Tooltip>
      </div>
      {branches && (
        <BranchModal projectId={projectId} onClose={() => setBranches(false)} onDone={() => void refresh()} />
      )}
    </div>
  )
}
