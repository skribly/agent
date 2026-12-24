/*
 * Shows pull request or merge request status and creation controls for a project branch.
 * It is used by the changes panel with GitHub CLI (gh) or GitLab CLI (glab) installation and authentication actions.
 *
 * Pull request or merge request after a push: through gh on GitHub or glab on GitLab, titled from the last commit and
 * without agent footers. On GitHub the person can also ask an agent to improve the title and body. A local repository
 * without origin can be published to GitHub after a confirmation. Without the CLI or without a login there is a button
 * that handles it. A new pull request or merge request can be opened as a draft; an open one can get a new title and
 * description from the same bar after later pushes, and a draft can be marked ready for review. On GitHub the build
 * artifacts of the open pull request can be listed under the bar.
 */
import { ExternalLink, GitPullRequest, Globe, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AgentId, ForgePrInfo, GitStatus, PrCurrent } from '@shared/types'
import { mrNumber } from '@shared/merge-request'
import { api } from '../../lib/api'
import { attempt, useApp } from '../../store/app'
import { tr } from '../../i18n'
import { InstallButton } from '../Install'
import { PrArtifacts } from './PrArtifacts'
import { Spinner } from '../ui'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'

export function PullRequest({ projectId, status, pushed }: { projectId: string; status: GitStatus; pushed: number }) {
  const project = useApp((s) => s.projects.find((p) => p.id === projectId))
  const settings = useApp((s) => s.settings)
  const agents = useApp((s) => s.agents)
  const [gh, setGh] = useState<ForgePrInfo>()
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [nonce, setNonce] = useState(0)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [asDraft, setAsDraft] = useState(false)
  const [current, setCurrent] = useState<PrCurrent | null>(null)
  const [editing, setEditing] = useState(false)
  const [seen, setSeen] = useState('')
  const draftKey = `${projectId}:${status.branch}:${pushed}`
  if (seen !== draftKey) {
    setSeen(draftKey)
    setTitle('')
    setBody('')
    setFormOpen(false)
  }
  const [publishOpen, setPublishOpen] = useState(false)
  const [repoName, setRepoName] = useState('')
  const [visibility, setVisibility] = useState<'private' | 'public'>('private')
  const [alsoPush, setAlsoPush] = useState(true)
  const [confirmPublic, setConfirmPublic] = useState(false)

  useEffect(() => {
    let alive = true
    setGh(undefined)
    void api
      .forgePrInfo(projectId)
      .then((g) => alive && setGh(g))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [projectId, nonce])

  useEffect(() => {
    if (!gh?.authenticated || !status.upstream) return setUrl(null)
    let alive = true
    void api
      .forgePrView(projectId)
      .then((u) => alive && setUrl(u))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [gh?.authenticated, projectId, status.branch, status.upstream, pushed])

  useEffect(() => {
    if (!url) return setCurrent(null)
    let alive = true
    void api
      .forgePrCurrent(projectId)
      .then((c) => alive && setCurrent(c))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [url, projectId, pushed, nonce])

  if (!gh || gh.remote === false) return null
  const base = project?.config.baseBranch
  const onBase = status.branch === base || (!base && ['main', 'master', 'develop'].includes(status.branch))
  const reload = (ok: boolean) => ok && setNonce((n) => n + 1)
  const gitlab = gh.forge === 'gitlab'
  const nounCap = gitlab ? 'Merge request' : 'Pull request'

  if (!gh.installed)
    return (
      <div className="pr-bar">
        <GitPullRequest size={14} />{' '}
        <span className="grow small muted">
          {gitlab
            ? 'Merge requesty prosto stąd — potrzebny GitLab CLI.'
            : 'Pull requesty prosto stąd — potrzebny GitHub CLI.'}
        </span>
        <InstallButton
          tool={gitlab ? 'glab' : 'gh'}
          small
          primary={false}
          label={gitlab ? 'Zainstaluj glab' : 'Zainstaluj gh'}
          onDone={reload}
        />
      </div>
    )
  if (!gh.authenticated)
    return (
      <div className="pr-bar">
        <GitPullRequest size={14} />{' '}
        <span className="grow small muted">
          {gitlab
            ? 'Zaloguj GitLab CLI, żeby tworzyć merge requesty.'
            : 'Zaloguj GitHub CLI, żeby tworzyć pull requesty.'}
        </span>
        <InstallButton
          tool={gitlab ? 'login:glab' : 'login:gh'}
          small
          primary={false}
          label={gitlab ? 'Zaloguj do GitLaba' : 'Zaloguj do GitHuba'}
          onDone={reload}
        />
      </div>
    )
  if (!gh.origin) {
    const publish = () => {
      if (visibility === 'public' && !confirmPublic) {
        setConfirmPublic(true)
        return
      }
      return attempt(async () => {
        setBusy(true)
        try {
          const r = await api.ghRepoPublish(projectId, {
            name: repoName.trim() || project?.name,
            visibility,
            push: alsoPush
          })
          useApp.getState().toast('ok', tr('Opublikowano repozytorium.'))
          void api.openExternal(r.url)
          setNonce((n) => n + 1)
        } finally {
          setBusy(false)
        }
      })
    }
    return (
      <div className="col" style={{ gap: 8 }}>
        <div className="pr-bar">
          <Globe size={14} />{' '}
          <span className="grow small muted ellipsis">{tr('To repozytorium nie ma jeszcze zdalnego origin.')}</span>
          <Button size="sm" isDisabled={busy} onPress={() => setPublishOpen((v) => !v)}>
            {publishOpen ? tr('Anuluj') : tr('Opublikuj repozytorium')}
          </Button>
        </div>
        {publishOpen && (
          <div className="card col" style={{ gap: 8, padding: 10 }}>
            <input
              className="sk-input"
              value={repoName}
              onChange={(e) => setRepoName(e.target.value)}
              placeholder={project?.name || tr('Nazwa repozytorium')}
              aria-label={tr('Nazwa repozytorium')}
            />
            <label className="row" style={{ gap: 8 }}>
              <input
                type="radio"
                name="visibility"
                checked={visibility === 'private'}
                onChange={() => {
                  setVisibility('private')
                  setConfirmPublic(false)
                }}
              />
              {tr('Prywatne (domyślnie)')}
            </label>
            <label className="row" style={{ gap: 8 }}>
              <input
                type="radio"
                name="visibility"
                checked={visibility === 'public'}
                onChange={() => setVisibility('public')}
              />
              {tr('Publiczne')}
            </label>
            <label className="row" style={{ gap: 8 }}>
              <input type="checkbox" checked={alsoPush} onChange={(e) => setAlsoPush(e.target.checked)} />
              {tr('Wypchnij bieżącą gałąź po utworzeniu')}
            </label>
            {confirmPublic ? (
              <div className="col" style={{ gap: 8 }}>
                <p className="small">{tr('Na pewno opublikować to repozytorium jako publiczne?')}</p>
                <div className="row" style={{ gap: 8 }}>
                  <Button size="sm" isDisabled={busy} onPress={() => void publish()}>
                    {tr('Opublikuj publicznie')}
                  </Button>
                  <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => setConfirmPublic(false)}>
                    {tr('Anuluj')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" isDisabled={busy} onPress={() => void publish()}>
                {visibility === 'private'
                  ? tr('Utwórz prywatne repozytorium i ustaw origin')
                  : tr('Dalej: repozytorium będzie publiczne')}
              </Button>
            )}
          </div>
        )}
      </div>
    )
  }
  const fillFromCommit = () =>
    attempt(async () => {
      const draft = await api.ghPrDraft(projectId)
      setTitle(draft.title)
      setBody(draft.body)
    })

  const amend = () =>
    attempt(async () => {
      setBusy(true)
      try {
        await api.forgePrAmend(projectId, { title, body })
        setEditing(false)
        setNonce((n) => n + 1)
      } finally {
        setBusy(false)
      }
    }, tr('Zapisano tytuł i opis.'))

  const markReady = () =>
    attempt(async () => {
      setBusy(true)
      try {
        await api.forgePrReady(projectId)
        setNonce((n) => n + 1)
      } finally {
        setBusy(false)
      }
    }, tr('Oznaczono jako gotowy do recenzji.'))

  if (url)
    return (
      <div className="col" style={{ gap: 8 }}>
        <div className="pr-bar">
          <GitPullRequest size={14} color="var(--ok)" />
          <span className="grow small ellipsis">
            {nounCap}:{' '}
            <a href={url} onClick={(e) => (e.preventDefault(), void api.openExternal(url))}>
              #{mrNumber(url) || url.split('/').pop()}
            </a>
          </span>
          <Tooltip content={gitlab ? 'Otwórz merge request w przeglądarce' : 'Otwórz pull request w przeglądarce'}>
            <IconButton
              label={gitlab ? 'Otwórz merge request' : 'Otwórz pull request'}
              tooltip={false}
              size="sm"

              onPress={() => void api.openExternal(url)}
            >
              <ExternalLink />
            </IconButton>
          </Tooltip>
          {current?.draft ? <span className="tiny muted">{tr('Szkic')}</span> : null}
          {current?.draft ? (
            <Button size="sm" variant="outline" isDisabled={busy} onPress={() => void markReady()}>
              {tr('Gotowy do recenzji')}
            </Button>
          ) : null}
          {current ? (
            <Button
              size="sm"
              variant="ghost"
              isDisabled={busy}
              onPress={() => {
                if (!editing) {
                  setTitle(current.title)
                  setBody(current.body)
                }
                setEditing((v) => !v)
              }}
            >
              {editing ? tr('Anuluj') : tr('Zmień tytuł i opis')}
            </Button>
          ) : null}
        </div>
        {!gitlab && <PrArtifacts projectId={projectId} number={Number(url.split('/').pop())} />}
        {editing && (
          <div className="card col" style={{ gap: 8, padding: 10 }}>
            <input
              className="sk-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label={tr('Tytuł pull requesta')}
            />
            <textarea
              className="sk-input"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              aria-label={tr('Opis (opcjonalny)')}
              rows={5}
            />
            <div className="row wrap" style={{ gap: 8 }}>
              <Button size="sm" variant="outline" isDisabled={busy} onPress={() => void fillFromCommit()}>
                {tr('Z commita')}
              </Button>
              <Button size="sm" isDisabled={busy || !title.trim()} onPress={() => void amend()}>
                {busy ? <Spinner /> : null} {tr('Zapisz tytuł i opis')}
              </Button>
            </div>
          </div>
        )}
      </div>
    )
  if (!status.upstream || status.ahead > 0 || onBase) return null

  const openForm = () => {
    setFormOpen(true)
    if (!title) void fillFromCommit()
  }

  const refine = () => {
    const agent = (
      agents.find((a) => a.installed && a.headless && a.id === settings?.defaultAgent) ||
      agents.find((a) => a.installed && a.headless)
    )?.id as AgentId | undefined
    if (!agent)
      return useApp
        .getState()
        .toast('error', tr('Brak agenta z trybem bez interfejsu (Claude Code, Codex, Cursor, Gemini…).'))
    return attempt(async () => {
      setBusy(true)
      try {
        const next = await api.prRefine(projectId, agent, { title, body })
        setTitle(next.title)
        setBody(next.body)
      } finally {
        setBusy(false)
      }
    }, tr('Agent dopracował tytuł i opis — sprawdź je przed utworzeniem pull requesta.'))
  }

  const create = () =>
    attempt(async () => {
      setBusy(true)
      try {
        const r = gitlab
          ? await api.forgePrCreate(projectId, asDraft)
          : await api.ghPrCreate(projectId, title, body, asDraft)
        setUrl(r.url)
        useApp
          .getState()
          .toast(
            'ok',
            r.created
              ? gitlab
                ? `Utworzono merge request #${mrNumber(r.url) || r.url.split('/').pop()}.`
                : `Utworzono pull request #${mrNumber(r.url) || r.url.split('/').pop()}.`
              : gitlab
                ? 'Merge request dla tej gałęzi już istnieje.'
                : 'Pull request dla tej gałęzi już istnieje.'
          )
      } finally {
        setBusy(false)
      }
    })

  if (gitlab)
    return (
      <div className="pr-bar">
        <GitPullRequest size={14} />{' '}
        <span className="grow small muted ellipsis">Gałąź wypchnięta{base ? ` — MR do ${base}` : ''}.</span>
        <label className="row small" style={{ gap: 6 }}>
          <input type="checkbox" checked={asDraft} onChange={(e) => setAsDraft(e.target.checked)} />
          {tr('Jako szkic')}
        </label>
        <Tooltip content="glab mr create — tytuł i opis z ostatniego commita, bez stopek Co-Authored-By">
          <Button size="sm" isDisabled={busy} onPress={() => void create()}>
            {busy ? <Spinner /> : <GitPullRequest />} Utwórz MR
          </Button>
        </Tooltip>
      </div>
    )

  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="pr-bar">
        <GitPullRequest size={14} />{' '}
        <span className="grow small muted ellipsis">
          {tr('Gałąź wypchnięta')}
          {base ? ` — PR do ${base}` : ''}.{gh.account ? ` ${tr(`Konto GitHub: ${gh.account}`)}.` : ''}
        </span>
        {!formOpen ? (
          <Tooltip
            content={tr(
              'Tytuł i opis z ostatniego commita, bez stopek agentów. Agenta możesz poprosić w następnym kroku.'
            )}
          >
            <Button size="sm" isDisabled={busy} onPress={openForm}>
              {tr('Utwórz PR')}
            </Button>
          </Tooltip>
        ) : (
          <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => setFormOpen(false)}>
            {tr('Anuluj')}
          </Button>
        )}
      </div>
      {formOpen && (
        <div className="card col" style={{ gap: 8, padding: 10 }}>
          <input
            className="sk-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={tr('Tytuł pull requesta')}
            aria-label={tr('Tytuł pull requesta')}
          />
          <textarea
            className="sk-input"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={tr('Opis (opcjonalny)')}
            aria-label={tr('Opis (opcjonalny)')}
            rows={4}
          />
          <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={asDraft} onChange={(e) => setAsDraft(e.target.checked)} />
            {tr('Jako szkic')}
          </label>
          <div className="row wrap" style={{ gap: 8 }}>
            <Button size="sm" variant="outline" isDisabled={busy} onPress={() => void fillFromCommit()}>
              {tr('Z commita')}
            </Button>
            <Button size="sm" variant="outline" isDisabled={busy} onPress={() => void refine()}>
              {busy ? <Spinner /> : <Sparkles />} {tr('Agent')}
            </Button>
            <Button size="sm" isDisabled={busy || !title.trim()} onPress={() => void create()}>
              {busy ? <Spinner /> : <GitPullRequest />} {tr('Utwórz PR')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
