/*
 * The pull requests side panel of the Code view: the open pull requests of the project, recently merged ones, saved
 * filter views, stacked pull requests, a review guide, an agent-written review tour on request and the detail of one (title, body, branches, checks and files).
 * Review, merge, auto-merge, revert, merge or rebase of a stack and checkout run through GitHub CLI, after a
 * confirmation for merge, revert and stack actions. Without gh or a login the panel offers to install or sign in, like
 * the bar on the changes panel.
 */
import { ArrowLeft, ExternalLink, GitPullRequest, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import type { GhInfo } from '@shared/types'
import type { ReviewGuide } from '@shared/review-guide'
import { linkedIssues } from '@shared/pr-issues'
import { tourText, type TourStop } from '@shared/review-tour'
import type { AgentId } from '@shared/types'
import type {
  PrMergeMethod,
  PrReviewKind,
  PrSavedView,
  PullRequestDetail,
  PullRequestSummary
} from '@shared/pull-request'
import { applyPrView, buildPrStacks, stackContaining } from '@shared/pull-request'
import { api } from '../../lib/api'
import { useApp } from '../../store/app'
import { tr } from '../../i18n'
import { Choice, Empty, Spinner } from '../ui'
import { PrArtifacts } from './PrArtifacts'
import { InstallButton } from '../Install'
import { Button, IconButton } from '@skribly/ui/actions'

const DECISION: Record<string, string> = {
  APPROVED: 'Zaakceptowany',
  CHANGES_REQUESTED: 'Poproszono o zmiany',
  REVIEW_REQUIRED: 'Czeka na przegląd'
}

const checksOf = (pr: PullRequestSummary): string => {
  const { passing, failing, pending, total } = pr.checks
  if (!total) return tr('Brak checków')
  if (failing) return `${tr('Checki')}: ${failing} ${tr('nieudane')}`
  if (pending) return `${tr('Checki')}: ${pending} ${tr('w toku')}`
  return `${tr('Checki')}: ${passing}/${total} ${tr('ok')}`
}

interface Snapshot {
  key: string
  gh?: GhInfo
  rows?: PullRequestSummary[]
  merged?: PullRequestSummary[]
  views?: PrSavedView[]
  selected?: string
  error?: string
}

export function PullRequestsPanel({ projectId }: { projectId: string }) {
  const toast = useApp((s) => s.toast)
  const [nonce, setNonce] = useState(0)
  const [open, setOpen] = useState<number>()
  const [detail, setDetail] = useState<PullRequestDetail>()
  const [guide, setGuide] = useState<ReviewGuide>()
  const [tour, setTour] = useState<TourStop[]>()
  const [touring, setTouring] = useState(false)
  const agents = useApp((s) => s.agents)
  const defaultAgent = useApp((s) => s.settings?.defaultAgent)
  const [snap, setSnap] = useState<Snapshot>({ key: '' })
  const key = `${projectId}:${nonce}`
  if (snap.key !== key) {
    setSnap({ key })
    setOpen(undefined)
    setDetail(undefined)
    setGuide(undefined)
    void api
      .ghInfo(projectId)
      .then((gh) => {
        setSnap((s) => (s.key === key ? { ...s, gh } : s))
        if (!gh.authenticated || gh.remote === false) return
        return Promise.all([api.ghPrList(projectId), api.ghPrListMerged(projectId), api.prViews(projectId)]).then(
          ([rows, merged, views]) => {
            setSnap((s) => (s.key === key ? { ...s, rows, merged, views: views.views, selected: views.selected } : s))
            return undefined
          }
        )
      })
      .catch((err: unknown) =>
        setSnap((s) =>
          s.key === key
            ? { ...s, error: err instanceof Error ? err.message : tr('Nie udało się wczytać listy pull requestów.') }
            : s
        )
      )
  }

  const openPr = (number: number) => {
    setOpen(number)
    setDetail(undefined)
    setTour(undefined)
    setConfirm(undefined)
    setConfirmRevert(false)
    setConfirmStack(undefined)
    setBody('')
    void api
      .ghPrGet(projectId, number)
      .then(setDetail)
      .catch((err: unknown) =>
        toast('error', err instanceof Error ? err.message : tr('Nie udało się wczytać pull requesta.'))
      )
    void api
      .reviewGuide(projectId)
      .then(setGuide)
      .catch(() => setGuide(undefined))
  }

  const [body, setBody] = useState('')
  const [confirm, setConfirm] = useState<PrMergeMethod>()
  const [confirmRevert, setConfirmRevert] = useState(false)
  const [confirmStack, setConfirmStack] = useState<'merge' | 'rebase'>()
  const [busy, setBusy] = useState(false)
  const [composing, setComposing] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [draftMine, setDraftMine] = useState(false)
  const [draftDrafts, setDraftDrafts] = useState(false)
  const [draftWaiting, setDraftWaiting] = useState(false)
  const [draftFailing, setDraftFailing] = useState(false)
  const [draftAuto, setDraftAuto] = useState(false)
  const [draftMerged, setDraftMerged] = useState(false)

  const afterChange = () => {
    setConfirm(undefined)
    setConfirmRevert(false)
    setConfirmStack(undefined)
    setNonce((n) => n + 1)
  }

  const selectView = (id: string) => {
    void api
      .prViewSelect(projectId, id)
      .then((next) => {
        setSnap((s) => ({ ...s, views: next.views, selected: next.selected }))
        return undefined
      })
      .catch((err: unknown) => toast('error', err instanceof Error ? err.message : tr('Nie udało się zapisać widoku.')))
  }

  const saveView = () => {
    const name = draftName.trim()
    if (!name) {
      toast('error', tr('Nazwa widoku jest wymagana.'))
      return
    }
    setBusy(true)
    void api
      .prViewSave(projectId, {
        name,
        state: draftMerged ? 'merged' : 'open',
        ...(draftDrafts ? { draft: true } : {}),
        ...(draftMine ? { authorMe: true } : {}),
        ...(draftWaiting ? { reviewDecision: 'REVIEW_REQUIRED' as const } : {}),
        ...(draftFailing ? { checks: 'failing' as const } : {}),
        ...(draftAuto ? { autoMerge: true } : {})
      })
      .then((next) => {
        setSnap((s) => ({ ...s, views: next.views, selected: next.selected }))
        setComposing(false)
        setDraftName('')
        toast('ok', tr('Zapisano widok.'))
        return undefined
      })
      .catch((err: unknown) => toast('error', err instanceof Error ? err.message : tr('Nie udało się zapisać widoku.')))
      .finally(() => setBusy(false))
  }

  const deleteView = (id: string) => {
    setBusy(true)
    void api
      .prViewDelete(projectId, id)
      .then((next) => {
        setSnap((s) => ({ ...s, views: next.views, selected: next.selected }))
        toast('ok', tr('Usunięto widok.'))
        return undefined
      })
      .catch((err: unknown) => toast('error', err instanceof Error ? err.message : tr('Nie udało się usunąć widoku.')))
      .finally(() => setBusy(false))
  }

  const mergeStack = () => {
    if (!open || !snap.rows) return
    const stack = stackContaining({ number: open }, buildPrStacks(snap.rows))
    const base = stack?.items[0]?.baseRefName
    if (!stack || !base) return
    setBusy(true)
    void api
      .ghPrMergeStack(
        projectId,
        stack.items.map((item) => item.number),
        'squash',
        base
      )
      .then(() => {
        toast('ok', tr('Zmergowano stos pull requestów.'))
        afterChange()
        return undefined
      })
      .catch((err: unknown) =>
        toast('error', err instanceof Error ? err.message : tr('Nie udało się zmergować stosu.'))
      )
      .finally(() => setBusy(false))
  }

  const rebaseStack = () => {
    if (!open || !snap.rows) return
    const stack = stackContaining({ number: open }, buildPrStacks(snap.rows))
    if (!stack) return
    setBusy(true)
    void api
      .ghPrRebaseStack(
        projectId,
        stack.items.map((item) => item.number)
      )
      .then(() => {
        toast('ok', tr('Zrobiono rebase stosu.'))
        afterChange()
        return undefined
      })
      .catch((err: unknown) =>
        toast('error', err instanceof Error ? err.message : tr('Nie udało się zrobić rebase stosu.'))
      )
      .finally(() => setBusy(false))
  }

  const reviewPr = (kind: PrReviewKind) => {
    if (!open) return
    setBusy(true)
    void api
      .ghPrReview(projectId, open, kind, body)
      .then(() => {
        toast('ok', tr('Wysłano recenzję.'))
        setBody('')
        afterChange()
        return undefined
      })
      .catch((err: unknown) =>
        toast('error', err instanceof Error ? err.message : tr('Nie udało się wysłać recenzji.'))
      )
      .finally(() => setBusy(false))
  }

  const mergePr = (method: PrMergeMethod) => {
    if (!open) return
    setBusy(true)
    void api
      .ghPrMerge(projectId, open, method, true)
      .then(() => {
        toast('ok', tr('Zmergowano pull request.'))
        afterChange()
        setOpen(undefined)
        return undefined
      })
      .catch((err: unknown) =>
        toast('error', err instanceof Error ? err.message : tr('Nie udało się zmergować pull requesta.'))
      )
      .finally(() => setBusy(false))
  }

  const checkoutPr = () => {
    if (!open) return
    setBusy(true)
    void api
      .ghPrCheckout(projectId, open)
      .then(() => toast('ok', tr('Pobrano gałąź pull requesta.')))
      .catch((err: unknown) =>
        toast('error', err instanceof Error ? err.message : tr('Nie udało się pobrać gałęzi pull requesta.'))
      )
      .finally(() => setBusy(false))
  }

  const toggleAuto = (enable: boolean) => {
    if (!open) return
    setBusy(true)
    void api
      .ghPrAutoMerge(projectId, open, enable, 'squash')
      .then(() => {
        toast('ok', enable ? tr('Włączono auto-merge.') : tr('Wyłączono auto-merge.'))
        afterChange()
        return undefined
      })
      .catch((err: unknown) =>
        toast('error', err instanceof Error ? err.message : tr('Nie udało się zmienić auto-merge.'))
      )
      .finally(() => setBusy(false))
  }

  const revertPr = () => {
    if (!open) return
    setBusy(true)
    void api
      .ghPrRevert(projectId, open)
      .then((url) => {
        toast('ok', tr('Utworzono pull request cofający zmiany.'))
        setConfirmRevert(false)
        afterChange()
        if (url) void api.openExternal(url)
        return undefined
      })
      .catch((err: unknown) =>
        toast('error', err instanceof Error ? err.message : tr('Nie udało się cofnąć pull requesta.'))
      )
      .finally(() => setBusy(false))
  }

  const reload = (ok?: boolean) => {
    if (ok === false) return
    setNonce((n) => n + 1)
  }

  const gh = snap.gh
  if (snap.key !== key || !gh) return <Spinner />
  if (gh.remote === false)
    return (
      <Empty
        icon={<GitPullRequest />}
        title={tr('Origin nie jest na GitHubie')}
        text={tr('Lista pull requestów działa przez GitHub CLI, gdy origin projektu jest na GitHubie.')}
      />
    )
  if (!gh.installed)
    return (
      <div className="pane col" style={{ flex: 1, padding: 12, gap: 10 }}>
        <p className="small muted">{tr('Pull requesty prosto stąd — potrzebny GitHub CLI.')}</p>
        <InstallButton tool="gh" small primary={false} label={tr('Zainstaluj gh')} onDone={reload} />
      </div>
    )
  if (!gh.authenticated)
    return (
      <div className="pane col" style={{ flex: 1, padding: 12, gap: 10 }}>
        <p className="small muted">{tr('Zaloguj GitHub CLI, żeby przeglądać pull requesty.')}</p>
        <InstallButton tool="login:gh" small primary={false} label={tr('Zaloguj do GitHuba')} onDone={reload} />
      </div>
    )

  if (open)
    return (
      <div className="pane col" style={{ flex: 1, padding: 12, gap: 10, minHeight: 0, overflow: 'auto' }}>
        <div className="row" style={{ gap: 8 }}>
          <IconButton label={tr('Wróć do listy')} size="sm" onPress={() => setOpen(undefined)}>
            <ArrowLeft />
          </IconButton>
          <strong className="ellipsis grow">
            #{open}
            {detail ? ` ${detail.title}` : ''}
          </strong>
          {detail && (
            <IconButton label={tr('Otwórz w przeglądarce')} size="sm" onPress={() => void api.openExternal(detail.url)}>
              <ExternalLink />
            </IconButton>
          )}
        </div>
        {!detail ? (
          <Spinner />
        ) : (
          <>
            <div className="small muted">
              {detail.isDraft ? `${tr('Szkic')} · ` : ''}
              {detail.headRefName} → {detail.baseRefName}
              {detail.author ? ` · ${detail.author}` : ''}
              {detail.reviewDecision ? ` · ${tr(DECISION[detail.reviewDecision] || detail.reviewDecision)}` : ''}
              {detail.autoMerge ? ` · ${tr('Auto-merge')}` : ''}
            </div>
            <div className="small">{checksOf(detail)}</div>
            <div className="small muted">
              +{detail.additions} / −{detail.deletions}
            </div>
            {detail.body ? (
              <pre className="small" style={{ whiteSpace: 'pre-wrap' }}>
                {detail.body}
              </pre>
            ) : (
              <p className="small muted">{tr('Brak opisu.')}</p>
            )}
            {linkedIssues(detail.title, detail.body, detail.url).length ? (
              <div className="col" style={{ gap: 2 }}>
                <strong className="small">{tr('Powiązane zgłoszenia')}</strong>
                <ul className="col" style={{ gap: 2, paddingLeft: 18, margin: 0 }}>
                  {linkedIssues(detail.title, detail.body, detail.url).map((issue) => (
                    <li key={`${issue.repo ?? ''}#${issue.number}`} className="small">
                      {issue.url ? (
                        <button type="button" className="link" onClick={() => void api.openExternal(issue.url ?? '')}>
                          {issue.repo ? `${issue.repo}#${issue.number}` : `#${issue.number}`}
                        </button>
                      ) : (
                        <span>{issue.repo ? `${issue.repo}#${issue.number}` : `#${issue.number}`}</span>
                      )}{' '}
                      <span className="muted">{issue.closes ? tr('zamyka') : tr('wspomina')}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <strong className="small">{tr('Pliki')}</strong>
            <ul className="col" style={{ gap: 4, paddingLeft: 18, margin: 0 }}>
              {detail.files.map((f) => (
                <li key={f.path} className="small">
                  <code>{f.path}</code>{' '}
                  <span className="muted">
                    +{f.additions} / −{f.deletions}
                  </span>
                </li>
              ))}
            </ul>

            <PrArtifacts projectId={projectId} number={open} />

            <div className="card col" style={{ gap: 8, padding: 10 }}>
              <div className="row" style={{ gap: 8 }}>
                <strong className="small grow">{tr('Trasa recenzji')}</strong>
                <Button
                  size="sm"
                  variant="outline"
                  isDisabled={touring || busy}
                  onPress={() => {
                    const agent = (
                      agents.find((a) => a.installed && a.headless && a.id === defaultAgent) ||
                      agents.find((a) => a.installed && a.headless)
                    )?.id as AgentId | undefined
                    if (!agent)
                      return toast(
                        'error',
                        tr('Brak agenta z trybem bez interfejsu (Claude Code, Codex, Cursor, Gemini…).')
                      )
                    if (!open) return
                    setTouring(true)
                    void api
                      .prTour(projectId, open, agent)
                      .then(setTour)
                      .catch((err: unknown) =>
                        toast('error', err instanceof Error ? err.message : tr('Agent nie zwrócił trasy recenzji.'))
                      )
                      .finally(() => setTouring(false))
                  }}
                >
                  {touring ? tr('Agent czyta zmiany…') : tour ? tr('Napisz od nowa') : tr('Poproś agenta o trasę')}
                </Button>
              </div>
              {tour ? (
                <>
                  <ol className="col" style={{ gap: 4, paddingLeft: 18, margin: 0 }}>
                    {tour.map((stop) => (
                      <li key={`${stop.file || ''}:${stop.line || ''}:${stop.note}`} className="small">
                        {stop.file && (
                          <>
                            <code>
                              {stop.file}
                              {stop.line ? `:${stop.line}` : ''}
                            </code>
                            {!stop.known && <span className="muted"> ({tr('poza tym pull requestem')})</span>} —{' '}
                          </>
                        )}
                        {stop.note}
                      </li>
                    ))}
                  </ol>
                  <div className="row wrap" style={{ gap: 8 }}>
                    <Button size="sm" variant="outline" isDisabled={busy} onPress={() => setBody(tourText(tour))}>
                      {tr('Wklej do komentarza')}
                    </Button>
                  </div>
                </>
              ) : (
                <p className="tiny muted">
                  {tr(
                    'Agent czyta diff bez prawa do zmian i pisze krótką listę miejsc do sprawdzenia. Nic nie jest wysyłane, dopóki sam nie wyślesz komentarza.'
                  )}
                </p>
              )}
            </div>
            {guide && (
              <div className="card col" style={{ gap: 8, padding: 10 }}>
                <strong className="small">{tr('Przewodnik recenzji')}</strong>
                <p className="tiny muted">
                  {guide.fallback
                    ? tr('Domyślna lista. Dodaj plik .skribly/review-guide.md w projekcie, żeby ją zastąpić.')
                    : guide.path}
                </p>
                <pre className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                  {guide.text}
                </pre>
                <div className="row wrap" style={{ gap: 8 }}>
                  <Button size="sm" variant="outline" isDisabled={busy} onPress={() => setBody(guide.text)}>
                    {tr('Wklej do komentarza')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    isDisabled={busy}
                    onPress={() => {
                      if (!open) return
                      setBusy(true)
                      void api
                        .ghPrReview(projectId, open, 'comment', guide.text)
                        .then(() => {
                          toast('ok', tr('Wysłano recenzję.'))
                          afterChange()
                          return undefined
                        })
                        .catch((err: unknown) =>
                          toast('error', err instanceof Error ? err.message : tr('Nie udało się wysłać recenzji.'))
                        )
                        .finally(() => setBusy(false))
                    }}
                  >
                    {tr('Wyślij jako komentarz recenzji')}
                  </Button>
                </div>
              </div>
            )}
            <label className="field">
              <span>{tr('Komentarz recenzji (opcjonalny)')}</span>
              <textarea className="sk-input" rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
            </label>
            <div className="row wrap" style={{ gap: 8 }}>
              <Button size="sm" isDisabled={busy} onPress={() => reviewPr('approve')}>
                {tr('Zatwierdź')}
              </Button>
              <Button size="sm" variant="outline" isDisabled={busy} onPress={() => reviewPr('request-changes')}>
                {tr('Poproś o zmiany')}
              </Button>
              <Button size="sm" variant="outline" isDisabled={busy} onPress={() => reviewPr('comment')}>
                {tr('Komentarz')}
              </Button>
              <Button size="sm" variant="outline" isDisabled={busy} onPress={checkoutPr}>
                {tr('Przełącz na tę gałąź')}
              </Button>
            </div>
            {detail.state === 'open' &&
              (confirm ? (
                <div className="card col" style={{ gap: 8, padding: 10 }}>
                  <p className="small">
                    {confirm === 'squash'
                      ? tr('Zmergować ten pull request metodą squash i usunąć gałąź zdalną?')
                      : confirm === 'rebase'
                        ? tr('Zmergować ten pull request metodą rebase i usunąć gałąź zdalną?')
                        : tr('Zmergować ten pull request metodą merge i usunąć gałąź zdalną?')}
                  </p>
                  <div className="row" style={{ gap: 8 }}>
                    <Button size="sm" isDisabled={busy} onPress={() => mergePr(confirm)}>
                      {tr('Zmerguj')}
                    </Button>
                    <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => setConfirm(undefined)}>
                      {tr('Anuluj')}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="row wrap" style={{ gap: 8 }}>
                  <Button size="sm" variant="outline" isDisabled={busy} onPress={() => setConfirm('squash')}>
                    {tr('Zmerguj (squash)')}
                  </Button>
                  <Button size="sm" variant="outline" isDisabled={busy} onPress={() => setConfirm('merge')}>
                    {tr('Zmerguj (merge)')}
                  </Button>
                  <Button size="sm" variant="outline" isDisabled={busy} onPress={() => setConfirm('rebase')}>
                    {tr('Zmerguj (rebase)')}
                  </Button>
                </div>
              ))}
            {detail.state === 'open' &&
              (detail.autoMerge ? (
                <Button size="sm" variant="outline" isDisabled={busy} onPress={() => toggleAuto(false)}>
                  {tr('Wyłącz auto-merge')}
                </Button>
              ) : (
                <Button size="sm" variant="outline" isDisabled={busy} onPress={() => toggleAuto(true)}>
                  {tr('Włącz auto-merge (squash)')}
                </Button>
              ))}
            {detail.state === 'open' &&
              snap.rows &&
              (() => {
                const stack = stackContaining(detail, buildPrStacks(snap.rows))
                if (!stack) return null
                const order = stack.items.map((item) => `#${item.number}`).join(' → ')
                return (
                  <div className="card col" style={{ gap: 8, padding: 10 }}>
                    <p className="small">
                      {tr('Stos')}: {order}
                    </p>
                    {confirmStack === 'merge' ? (
                      <div className="col" style={{ gap: 8 }}>
                        <p className="small">
                          {tr('Zmergować ten stos metodą squash i usunąć gałęzie zdalne?')} {order}
                        </p>
                        <div className="row" style={{ gap: 8 }}>
                          <Button size="sm" isDisabled={busy} onPress={mergeStack}>
                            {tr('Zmerguj stos')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            isDisabled={busy}
                            onPress={() => setConfirmStack(undefined)}
                          >
                            {tr('Anuluj')}
                          </Button>
                        </div>
                      </div>
                    ) : confirmStack === 'rebase' ? (
                      <div className="col" style={{ gap: 8 }}>
                        <p className="small">
                          {tr('Zrobić rebase tego stosu, od podstawy?')} {order}
                        </p>
                        <div className="row" style={{ gap: 8 }}>
                          <Button size="sm" isDisabled={busy} onPress={rebaseStack}>
                            {tr('Rebase stosu')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            isDisabled={busy}
                            onPress={() => setConfirmStack(undefined)}
                          >
                            {tr('Anuluj')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="row wrap" style={{ gap: 8 }}>
                        <Button size="sm" variant="outline" isDisabled={busy} onPress={() => setConfirmStack('merge')}>
                          {tr('Zmerguj stos')}
                        </Button>
                        <Button size="sm" variant="outline" isDisabled={busy} onPress={() => setConfirmStack('rebase')}>
                          {tr('Rebase stosu')}
                        </Button>
                      </div>
                    )}
                  </div>
                )
              })()}
            {detail.state === 'merged' &&
              (confirmRevert ? (
                <div className="card col" style={{ gap: 8, padding: 10 }}>
                  <p className="small">{tr('Utworzyć pull request cofający ten merge?')}</p>
                  <div className="row" style={{ gap: 8 }}>
                    <Button size="sm" isDisabled={busy} onPress={revertPr}>
                      {tr('Cofnij merge')}
                    </Button>
                    <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => setConfirmRevert(false)}>
                      {tr('Anuluj')}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button size="sm" variant="outline" isDisabled={busy} onPress={() => setConfirmRevert(true)}>
                  {tr('Cofnij merge')}
                </Button>
              ))}
          </>
        )}
      </div>
    )

  const prRow = (pr: PullRequestSummary) => (
    <li key={pr.number} style={{ listStyle: 'none', borderTop: '1px solid var(--border)' }}>
      <Button variant="ghost" size="sm" onPress={() => openPr(pr.number)}>
        <span className="col" style={{ alignItems: 'flex-start', gap: 2, textAlign: 'start' }}>
          <span className="ellipsis">
            #{pr.number} {pr.isDraft ? `${tr('Szkic')}: ` : ''}
            {pr.title}
            {pr.autoMerge ? ` · ${tr('Auto-merge')}` : ''}
          </span>
          <span className="tiny muted">
            {pr.headRefName} → {pr.baseRefName}
            {pr.author ? ` · ${pr.author}` : ''} · {checksOf(pr)}
          </span>
        </span>
      </Button>
    </li>
  )

  const view = (snap.views ?? []).find((v) => v.id === (snap.selected ?? 'open')) ?? {
    id: 'open',
    name: 'Otwarte',
    builtin: true,
    state: 'open' as const
  }
  const filtered = applyPrView(snap.rows ?? [], snap.merged ?? [], view, snap.gh?.user)
  const current = (snap.views ?? []).find((v) => v.id === snap.selected)

  return (
    <div className="pane col" style={{ flex: 1, minHeight: 0 }}>
      <div className="row" style={{ padding: '8px 12px', gap: 8 }}>
        <strong className="grow">{view.builtin ? tr(view.name) : view.name}</strong>
        <IconButton label={tr('Odśwież')} size="sm" onPress={() => reload()}>
          <RefreshCw />
        </IconButton>
      </div>
      {gh.account && (
        <p className="tiny muted ellipsis" style={{ padding: '0 12px 8px', margin: 0 }}>
          {tr(`Konto GitHub: ${gh.account}`)}
        </p>
      )}
      {snap.views && snap.views.length > 0 && (
        <div className="row wrap" style={{ padding: '0 12px 8px', gap: 8 }}>
          <Choice
            label={tr('Zapisane widoki')}
            value={snap.selected ?? 'open'}
            onChange={selectView}
            options={snap.views.map((item) => ({ value: item.id, label: item.builtin ? tr(item.name) : item.name }))}
          />
          <Button size="sm" variant="ghost" onPress={() => setComposing((v) => !v)}>
            {composing ? tr('Anuluj') : tr('Nowy widok')}
          </Button>
          {current && !current.builtin && (
            <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => deleteView(current.id)}>
              {tr('Usuń widok')}
            </Button>
          )}
        </div>
      )}
      {composing && (
        <div className="card col" style={{ margin: '0 12px 8px', gap: 8, padding: 10 }}>
          <input
            className="sk-input"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder={tr('Nazwa widoku')}
            aria-label={tr('Nazwa widoku')}
          />
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={draftDrafts} onChange={(e) => setDraftDrafts(e.target.checked)} />
            {tr('Szkice')}
          </label>
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={draftMine} onChange={(e) => setDraftMine(e.target.checked)} />
            {tr('Moje')}
          </label>
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={draftWaiting} onChange={(e) => setDraftWaiting(e.target.checked)} />
            {tr('Czekają na przegląd')}
          </label>
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={draftFailing} onChange={(e) => setDraftFailing(e.target.checked)} />
            {tr('Nieudane checki')}
          </label>
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={draftAuto} onChange={(e) => setDraftAuto(e.target.checked)} />
            {tr('Auto-merge')}
          </label>
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={draftMerged} onChange={(e) => setDraftMerged(e.target.checked)} />
            {tr('Ostatnio zmergowane')}
          </label>
          <Button size="sm" isDisabled={busy} onPress={saveView}>
            {tr('Zapisz widok')}
          </Button>
        </div>
      )}
      {snap.rows === undefined && !snap.error ? (
        <div style={{ padding: 12 }}>
          <Spinner />
        </div>
      ) : snap.error ? (
        <p className="small" style={{ padding: 12, color: 'var(--danger)' }}>
          {snap.error}
        </p>
      ) : !filtered.length ? (
        <Empty
          icon={<GitPullRequest />}
          title={tr('Brak pull requestów w tym widoku')}
          text={tr('Zmień widok albo zapisz nowy, żeby zawęzić listę.')}
        />
      ) : (
        <ul className="col" style={{ gap: 0, padding: 0, margin: 0, overflow: 'auto' }}>
          {(() => {
            const stacks = buildPrStacks(snap.rows ?? []).filter((stack) =>
              stack.items.some((item) => filtered.some((pr) => pr.number === item.number))
            )
            const inStack = new Set(stacks.flatMap((stack) => stack.items.map((item) => item.number)))
            return (
              <>
                {stacks.map((stack) => (
                  <li key={stack.items.map((item) => item.number).join('-')} style={{ listStyle: 'none' }}>
                    <p className="tiny muted" style={{ padding: '8px 12px 0' }}>
                      {tr('Stos')}: {stack.items.map((item) => `#${item.number}`).join(' → ')}
                    </p>
                    <ul className="col" style={{ gap: 0, padding: 0, margin: 0 }}>
                      {stack.items
                        .filter((item) => filtered.some((pr) => pr.number === item.number))
                        .map((pr) => prRow(pr))}
                    </ul>
                  </li>
                ))}
                {filtered.filter((pr) => !inStack.has(pr.number)).map((pr) => prRow(pr))}
              </>
            )
          })()}
        </ul>
      )}
    </div>
  )
}
