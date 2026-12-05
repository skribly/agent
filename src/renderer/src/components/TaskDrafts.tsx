/*
 * The drafts of a task: the estimate, the comment, the merge request text and the end-to-end test report that the stage
 * buttons write into the task folder. Each draft can be edited, copied and removed. "Wyślij do trackera" posts an
 * estimate, a comment or the test report (as evidence on the issue) only after
 * the person confirms in a dialog, and never by default; the merge request draft is copy only, since Skribly does not
 * talk to a forge. The end-to-end report shows its counts of passed, failed and not run criteria above the text, and its
 * dialog lists the screenshots of drafts/e2e/: on a tracker that takes files (GitLab, Jira, Redmine) a ticked box uploads them
 * with the comment, only when the person presses send.
 */

import { Copy, ExternalLink, Save, Send, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Task, TaskDraft, TaskE2eShot } from '@shared/types'
import { DRAFT_LABEL } from '@shared/task-stages'
import { parseE2eReport } from '@shared/e2e-report'
import { Segmented } from '@skribly/ui/navigation'
import { Button } from '@skribly/ui/actions'
import { Checkbox } from '@skribly/ui/forms'
import { Markdown, Modal } from './ui'
import { api, on } from '../lib/api'
import { ago } from '../lib/format'
import { attempt, useApp } from '../store/app'

function E2eCounts({ text }: { text: string }) {
  const summary = parseE2eReport(text)
  if (!summary.rows.length) return <span className="tiny muted">Raport nie ma jeszcze tabeli wyników kryteriów.</span>
  return (
    <div className="row wrap small" style={{ gap: 12 }} aria-label="Wyniki kryteriów">
      <span style={{ color: 'var(--ok)' }}>
        Zaliczone: <strong>{summary.passed}</strong>
      </span>
      <span style={{ color: 'var(--danger)' }}>
        Niezaliczone: <strong>{summary.failed}</strong>
      </span>
      <span className="muted">
        Nie uruchomione: <strong>{summary.notRun}</strong>
      </span>
    </div>
  )
}

export function TaskDrafts({ task }: { task: Task }) {
  const projectId = useApp((s) => s.projectId)
  return projectId ? <DraftsBox key={`${projectId}:${task.key}`} task={task} projectId={projectId} /> : null
}

function DraftsBox({ task, projectId }: { task: Task; projectId: string }) {
  const [drafts, setDrafts] = useState<TaskDraft[]>([])
  const [kind, setKind] = useState<TaskDraft['kind']>()
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState(false)
  const [shots, setShots] = useState<{ list: TaskE2eShot[]; attach: boolean; on: boolean }>()
  useEffect(() => {
    let live = true
    const load = () =>
      void api.taskDrafts(task.key, projectId).then(
        (list) => live && setDrafts(list),
        () => undefined
      )
    load()
    const off = on('term:status', (t) => {
      if (t.taskKey === task.key && ['done', 'idle', 'exited'].includes(t.status)) load()
    })
    return () => {
      live = false
      off()
    }
  }, [task.key, projectId])
  const current = drafts.find((d) => d.kind === kind) || drafts[0]
  if (!drafts.length || !current) return null
  const text = edits[`${current.kind}:${current.updated}`] ?? current.text
  const setText = (value: string) => setEdits((all) => ({ ...all, [`${current.kind}:${current.updated}`]: value }))
  const dirty = text !== current.text
  const canPost = task.trackerKind !== 'local' && current.kind !== 'mr'
  const apply = (next: TaskDraft[]) => setDrafts(next)
  const save = () =>
    attempt(
      async () => apply(await api.taskDraftSave({ projectId, key: task.key, kind: current.kind, text })),
      'Zapisano szkic.'
    )
  const copy = () =>
    attempt(async () => {
      await navigator.clipboard.writeText(text)
    }, 'Skopiowano szkic.')
  const openMergeRequest = () =>
    attempt(async () => {
      const info = await api.taskMergeRequest({ projectId, key: task.key, text })
      if (!info.url) {
        throw new Error(
          info.reason === 'no-branch'
            ? 'To zadanie nie ma jeszcze gałęzi: zacznij je z agentem.'
            : info.reason === 'no-remote'
              ? 'Projekt nie ma zdalnego repozytorium origin.'
              : 'Adres origin nie wskazuje na GitHub ani GitLab.'
        )
      }
      await api.openExternal(info.url)
    })
  const remove = () =>
    attempt(async () => {
      apply(await api.taskDraftRemove({ projectId, key: task.key, kind: current.kind }))
      setKind(undefined)
    }, 'Usunięto szkic.')
  const openConfirm = () =>
    attempt(async () => {
      setShots(undefined)
      setConfirming(true)
      if (current.kind !== 'e2e') return
      const [found, caps] = await Promise.all([
        api.taskE2eShots(projectId, task.key),
        api.trackerCapabilities(task.trackerId)
      ])
      setShots({ list: found, attach: caps.attach, on: caps.attach && found.length > 0 })
    })
  const post = () =>
    attempt(async () => {
      if (shots?.on && shots.list.length)
        await api.taskCommentShots({
          trackerId: task.trackerId,
          projectId,
          key: task.key,
          markdown: text,
          shots: shots.list.map((shot) => shot.name)
        })
      else await api.taskComment(task.trackerId, task.key, text)
      setConfirming(false)
    }, `Dodano komentarz do ${task.key}.`)
  return (
    <div className="col task-drafts" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <h3 className="grow">Szkice</h3>
        <Segmented
          label="Rodzaj szkicu"
          size="sm"
          value={current.kind}
          onChange={setKind}
          options={drafts.map((d) => ({ value: d.kind, label: DRAFT_LABEL[d.kind] }))}
        />
      </div>
      {current.kind === 'e2e' && <E2eCounts text={text} />}
      <textarea
        className="sk-textarea"
        aria-label="Treść szkicu"
        rows={9}
        value={text}
        onChange={(e) => setText(e.target.value)}
        style={{ fontFamily: 'var(--mono)', fontSize: 12.5 }}
      />
      <div className="row wrap" style={{ gap: 6 }}>
        <Button variant="outline" size="sm" onPress={() => void copy()}>
          <Copy /> Kopiuj
        </Button>
        <Button variant="outline" size="sm" isDisabled={!dirty} onPress={() => void save()}>
          <Save /> Zapisz zmiany
        </Button>
        {current.kind === 'mr' && (
          <Button variant="outline" size="sm" isDisabled={!text.trim()} onPress={() => void openMergeRequest()}>
            <ExternalLink /> Otwórz stronę merge requestu
          </Button>
        )}
        {canPost && (
          <Button size="sm" isDisabled={!text.trim()} onPress={() => void openConfirm()}>
            <Send /> Wyślij do trackera
          </Button>
        )}
        <span className="grow" />
        <span className="tiny muted">zapisano {ago(current.updated)}</span>
        <Button variant="outline" size="sm" onPress={() => void remove()}>
          <Trash2 /> Usuń szkic
        </Button>
      </div>
      <span className="tiny muted">
        {current.kind === 'mr'
          ? 'Szkic merge requesta kopiujesz albo otwierasz w przeglądarce na stronie nowego merge requestu GitHub lub GitLab; tam sam go zatwierdzasz.'
          : 'Nic nie trafia do trackera, dopóki sam tego nie potwierdzisz.'}
      </span>
      {confirming && (
        <Modal
          title={`Wysłać komentarz do ${task.key}?`}
          wide
          onClose={() => setConfirming(false)}
          footer={
            <>
              <Button variant="outline" onPress={() => setConfirming(false)}>
                Anuluj
              </Button>
              <Button isDisabled={current.kind === 'e2e' && !shots} onPress={() => void post()}>
                <Send /> Wyślij komentarz
              </Button>
            </>
          }
        >
          <p className="muted">
            Ten tekst pojawi się w trackerze jako Twój komentarz. Tego kroku nie da się cofnąć ze Skribly.
          </p>
          <div className="card flat" style={{ maxHeight: 320, overflow: 'auto' }}>
            <Markdown text={text} />
          </div>
          {shots && shots.list.length > 0 && (
            <div className="col" style={{ gap: 6, marginTop: 10 }}>
              {shots.attach ? (
                <Checkbox isSelected={shots.on} onChange={(attachOn) => setShots({ ...shots, on: attachOn })}>
                  Dołącz zrzuty ekranu z drafts/e2e/ ({shots.list.length})
                </Checkbox>
              ) : (
                <span className="small muted">
                  Ten tracker nie przyjmuje plików przez API: zrzuty zostają w drafts/e2e/.
                </span>
              )}
              <ul className="small muted" style={{ margin: 0 }}>
                {shots.list.map((shot) => (
                  <li key={shot.name}>
                    {shot.name} · {Math.max(1, Math.round(shot.size / 1024))} KB
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
