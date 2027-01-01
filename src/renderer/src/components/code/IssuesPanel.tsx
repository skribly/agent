/*
 * Browse, open and comment on the project's GitHub issues in the code view,
 * and link one to a chat session of the same project.
 */
import { CircleDot, MessageSquarePlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { GhInfo } from '@shared/types'
import type { IssueListState, IssueLink, RepoIssue } from '@shared/github-issues'
import { issueSessionPrompt } from '@shared/github-issues'
import { api } from '../../lib/api'
import { attempt, useApp } from '../../store/app'
import { useChats } from '../../store/chats'
import { InstallButton } from '../Install'
import { Spinner } from '../ui'
import { Button } from '@skribly/ui/actions'

function linkToSession(projectId: string, issue: IssueLink) {
  const project = useApp.getState().projects.find((p) => p.id === projectId)
  if (!project) throw new Error('Nie znaleziono projektu.')
  const chats = useChats.getState().chats.filter((c) => c.projectId === projectId && !c.archived)
  const target = chats.findLast((c) => !c.busy) || chats[chats.length - 1]
  const link = { number: issue.number, title: issue.title, url: issue.url }
  if (target) {
    useChats
      .getState()
      .patch(target.id, { issue: link, title: target.messages.length ? target.title : `#${link.number} ${link.title}` })
    useApp.getState().toast('ok', `Połączono czat ze zgłoszeniem #${link.number}.`)
    return
  }
  const agent = useApp.getState().agents.find((a) => a.installed)?.id
  if (!agent) throw new Error('Brak zainstalowanego agenta — połącz zgłoszenie z czatem, gdy jeden będzie dostępny.')
  const id = useChats.getState().open({
    agent,
    cwd: project.path,
    projectId,
    title: `#${link.number} ${link.title}`,
    allowEdits: true,
    dock: true,
    issue: link
  })
  void useChats.getState().send(id, issueSessionPrompt(link))
  useApp.getState().toast('ok', `Otwarto czat dla zgłoszenia #${link.number}.`)
}

export function IssuesPanel({ projectId }: { projectId: string }) {
  const [gh, setGh] = useState<GhInfo>()
  const [state, setState] = useState<IssueListState>('open')
  const [issues, setIssues] = useState<RepoIssue[]>()
  const [error, setError] = useState<string>()
  const [open, setOpen] = useState<RepoIssue>()
  const [busy, setBusy] = useState(false)
  const [comment, setComment] = useState('')
  const [seenProject, setSeenProject] = useState(projectId)
  if (seenProject !== projectId) {
    setSeenProject(projectId)
    setGh(undefined)
    setIssues(undefined)
    setOpen(undefined)
    setError(undefined)
    setComment('')
  }
  const authenticated = gh?.authenticated === true

  useEffect(() => {
    let alive = true
    void api
      .ghInfo(projectId)
      .then((info) => {
        if (alive) setGh(info)
        return undefined
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [projectId])

  useEffect(() => {
    if (!authenticated) return
    let alive = true
    void api
      .ghIssueList(projectId, state)
      .then((list) => {
        if (!alive) return undefined
        setIssues(list)
        setOpen((current) => (current ? list.find((i) => i.number === current.number) || current : undefined))
        return undefined
      })
      .catch((err: unknown) => {
        if (!alive) return undefined
        setIssues([])
        setError(err instanceof Error ? err.message : 'Nie udało się pobrać zgłoszeń.')
        return undefined
      })
    return () => {
      alive = false
    }
  }, [authenticated, projectId, state])

  if (!gh || gh.remote === false) return null
  const reload = (ok: boolean) => {
    if (!ok) return
    void api
      .ghInfo(projectId)
      .then((info) => {
        setGh(info)
        return undefined
      })
      .catch(() => undefined)
    void api
      .ghIssueList(projectId, state)
      .then((list) => {
        setIssues(list)
        return undefined
      })
      .catch(() => undefined)
  }

  if (!gh.installed)
    return (
      <div className="pr-bar">
        <CircleDot size={14} /> <span className="grow small muted">Zgłoszenia prosto stąd — potrzebny GitHub CLI.</span>
        <InstallButton tool="gh" small primary={false} label="Zainstaluj gh" onDone={reload} />
      </div>
    )
  if (!gh.authenticated)
    return (
      <div className="pr-bar">
        <CircleDot size={14} />{' '}
        <span className="grow small muted">Zaloguj GitHub CLI, żeby przeglądać zgłoszenia.</span>
        <InstallButton tool="login:gh" small primary={false} label="Zaloguj do GitHuba" onDone={reload} />
      </div>
    )

  const show = async (number: number) => {
    setBusy(true)
    try {
      const issue = await api.ghIssueView(projectId, number)
      setOpen(issue)
    } catch (err) {
      useApp.getState().toast('error', err instanceof Error ? err.message : 'Nie udało się otworzyć zgłoszenia.')
    } finally {
      setBusy(false)
    }
  }

  const sendComment = () =>
    attempt(async () => {
      if (!open) return
      const text = comment.trim()
      if (!text) return
      await api.ghIssueComment(projectId, open.number, text)
      setComment('')
      const issue = await api.ghIssueView(projectId, open.number)
      setOpen(issue)
      useApp.getState().toast('ok', 'Komentarz dodany.')
    })

  return (
    <div className="issues-panel">
      <div className="pane-head" style={{ minHeight: 30, border: 0, flexWrap: 'wrap' }}>
        <span className="grow" style={{ minWidth: 'max-content' }}>
          Zgłoszenia
        </span>
        {busy || (authenticated && !issues && !error) ? <Spinner /> : null}
        <div className="row">
          <Button size="sm" variant={state === 'open' ? 'primary' : 'outline'} onPress={() => setState('open')}>
            Otwarte
          </Button>
          <Button size="sm" variant={state === 'closed' ? 'primary' : 'outline'} onPress={() => setState('closed')}>
            Zamknięte
          </Button>
          <Button size="sm" variant={state === 'all' ? 'primary' : 'outline'} onPress={() => setState('all')}>
            Wszystkie
          </Button>
        </div>
      </div>
      {error ? (
        <div className="muted small" style={{ padding: '4px 12px', color: 'var(--danger)' }}>
          {error}
        </div>
      ) : null}
      {!open && (
        <div className="issues-list">
          {(issues || []).map((issue) => (
            <div key={issue.number} className="toolbar-row" style={{ padding: '4px 8px' }}>
              <Button
                size="sm"
                variant="ghost"
                onPress={() => void show(issue.number)}
                style={{ justifyContent: 'flex-start', flex: 1 }}
              >
                <CircleDot size={14} color={issue.state === 'OPEN' ? 'var(--ok)' : 'var(--muted)'} />
                <span className="ellipsis">
                  #{issue.number} {issue.title}
                </span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onPress={() => void attempt(() => Promise.resolve(linkToSession(projectId, issue)))}
              >
                Połącz z czatem
              </Button>
            </div>
          ))}
          {issues && !issues.length && !error ? (
            <div className="muted small" style={{ padding: '4px 12px' }}>
              Brak zgłoszeń w tym filtrze.
            </div>
          ) : null}
        </div>
      )}
      {open ? (
        <div style={{ padding: '4px 10px 10px' }}>
          <div className="toolbar-row">
            <Button size="sm" variant="outline" onPress={() => setOpen(undefined)}>
              Wróć do listy
            </Button>
            <Button size="sm" variant="outline" onPress={() => void api.openExternal(open.url)}>
              Otwórz na GitHubie
            </Button>
            <Button
              size="sm"
              variant="outline"
              onPress={() => void attempt(() => Promise.resolve(linkToSession(projectId, open)))}
            >
              Połącz z czatem
            </Button>
          </div>
          <p className="small" style={{ margin: '8px 0 4px' }}>
            #{open.number} {open.title}
            <span className="muted"> · {open.state === 'OPEN' ? 'otwarte' : 'zamknięte'}</span>
            {open.author ? <span className="muted"> · {open.author}</span> : null}
          </p>
          {open.labels.length ? <p className="muted small">{open.labels.join(', ')}</p> : null}
          {open.body ? (
            <pre className="small" style={{ whiteSpace: 'pre-wrap', margin: '8px 0' }}>
              {open.body}
            </pre>
          ) : null}
          {(open.comments || []).map((item, i) => (
            <div key={`${item.author}-${item.createdAt || i}`} className="small" style={{ margin: '8px 0' }}>
              <div className="muted">
                {item.author}
                {item.createdAt ? ` · ${item.createdAt}` : ''}
              </div>
              <pre style={{ whiteSpace: 'pre-wrap', margin: '4px 0 0' }}>{item.body}</pre>
            </div>
          ))}
          <textarea
            className="sk-textarea"
            placeholder="Komentarz do zgłoszenia"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <Button size="sm" isDisabled={!comment.trim() || busy} onPress={() => void sendComment()}>
            <MessageSquarePlus size={14} /> Dodaj komentarz
          </Button>
        </div>
      ) : null}
    </div>
  )
}
