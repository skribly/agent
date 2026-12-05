/*
 * This component displays a task and manages its comments, assignment, timing, and agent actions.
 * The renderer uses it for detailed task work and task lifecycle operations.
 *
 * Tracker task management from Skribly: status, assignment, comment, work time and new tasks. A button the
 * tracker does not support is disabled with a hint, since title does not work on a disabled button. Comments
 * and the description of a new task are Markdown with a preview. STATE.md becomes a comment that summarizes
 * the agent work (without the title and empty template items). A new task takes the default account and
 * project from the settings of the current Skribly project.
 */

import { Bot, Clock, ExternalLink, MessageSquarePlus, Play, Plus, Send, UserCheck, UserMinus } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type {
  Task,
  TrackerAccount,
  TrackerCapabilities,
  TrackerCreateMeta,
  TrackerOption,
  TrackerProject
} from '@shared/types'
import { Choice, Markdown, Modal, RefInput, Spinner } from '../components/ui'
import { Segmented } from '@skribly/ui/navigation'
import { api } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Button, IconButton, ToggleButton } from '@skribly/ui/actions'
import { Checkbox, Input, Select } from '@skribly/ui/forms'

const KIND_NAME: Record<string, string> = {
  skribly: 'Skribly Tracker',
  redmine: 'Redmine',
  jira: 'Jira',
  github: 'GitHub',
  gitlab: 'GitLab',
  linear: 'Linear'
}
const focusOnMount = (el: HTMLElement | null) => {
  el?.focus()
}

const today = () => new Date().toLocaleDateString('sv-SE')

const Gate = ({ ok, why, children }: { ok: boolean; why: string; children: ReactNode }) =>
  ok ? (
    <>{children}</>
  ) : (
    <span title={why} style={{ display: 'inline-flex' }}>
      {children}
    </span>
  )

function MarkdownField({
  value,
  onChange,
  rows = 8,
  placeholder
}: {
  value: string
  onChange: (v: string) => void
  rows?: number
  placeholder?: string
}) {
  const [tab, setTab] = useState<'edit' | 'preview'>('edit')
  return (
    <div className="col" style={{ gap: 6 }}>
      <Segmented
        label="Edycja opisu"
        size="sm"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'edit', label: 'Markdown' },
          { value: 'preview', label: 'Podgląd' }
        ]}
      />
      {tab === 'edit' ? (
        <textarea
          className="sk-textarea"
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          style={{ fontFamily: 'var(--mono)', fontSize: 12.5 }}
        />
      ) : (
        <div className="card flat" style={{ minHeight: rows * 18, maxHeight: 360, overflow: 'auto' }}>
          <Markdown text={value || '_Nic do pokazania._'} />
        </div>
      )}
    </div>
  )
}

export function stateToComment(state: string): string {
  const body = state
    .replace(/^# .*\n+/, '')
    .split('\n')
    .filter((l) => !/^\s*-\s*$/.test(l))
    .join('\n')
    .replace(/^## (.+)$/gm, '**$1**')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return `### Podsumowanie pracy\n\n${body}\n\n_Wysłane ze Skribly._`
}

function CommentModal({ task, onClose, onDone }: { task: Task; onClose: () => void; onDone: () => void }) {
  const projectId = useApp((s) => s.projectId)
  const [text, setText] = useState('')
  const [state, setState] = useState<string | null>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void api.taskLocalState(task.key, projectId).then(setState, () => setState(null))
  }, [task.key, projectId])
  const send = () =>
    attempt(async () => {
      setBusy(true)
      try {
        await api.taskComment(task.trackerId, task.key, text)
        onDone()
        onClose()
      } finally {
        setBusy(false)
      }
    }, `Dodano komentarz do ${task.key}.`)
  return (
    <Modal
      title={`Komentarz: ${task.key}`}
      wide
      onClose={onClose}
      footer={
        <>
          <Gate
            ok={!!state}
            why="To zadanie nie ma jeszcze pliku STATE.md — zacznij je z agentem, a podsumowanie pojawi się tutaj."
          >
            <Button variant="outline" isDisabled={!state} onPress={() => state && setText(stateToComment(state))}>
              <Bot /> Wyślij podsumowanie od agenta
            </Button>
          </Gate>
          <span className="grow" />
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!text.trim() || busy} onPress={() => void send()}>
            {busy ? <Spinner /> : <Send />} Wyślij
          </Button>
        </>
      }
    >
      <MarkdownField
        value={text}
        onChange={setText}
        rows={10}
        placeholder="Treść komentarza w Markdown — Skribly zamieni go na format trackera (np. ADF w Jira Cloud)."
      />
    </Modal>
  )
}

function LogTimeModal({
  task,
  caps,
  onClose,
  onDone
}: {
  task: Task
  caps: TrackerCapabilities
  onClose: () => void
  onDone: () => void
}) {
  const [hours, setHours] = useState('1')
  const [date, setDate] = useState(today())
  const [comment, setComment] = useState('')
  const [activities, setActivities] = useState<TrackerOption[]>([])
  const [activity, setActivity] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!caps.activities) return
    void api.trackerActivities(task.trackerId).then(
      (list) => {
        setActivities(list)
        setActivity((list.find((a) => a.current) || list[0])?.id || '')
        return list
      },
      () => undefined
    )
  }, [task.trackerId, caps.activities])
  const value = Number(hours.replace(',', '.'))
  const save = () =>
    attempt(async () => {
      setBusy(true)
      try {
        await api.taskLogTime(task.trackerId, task.key, {
          hours: value,
          comment: comment.trim() || undefined,
          date,
          activityId: activity || undefined
        })
        onDone()
        onClose()
      } finally {
        setBusy(false)
      }
    }, `Zalogowano ${value} h w ${task.key}.`)
  return (
    <Modal
      title={`Zaloguj czas: ${task.key}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!(value > 0 && value <= 24) || busy} onPress={() => void save()}>
            {busy ? <Spinner /> : <Clock />} Zaloguj
          </Button>
        </>
      }
    >
      <div className="grid cols-2" style={{ gap: 10 }}>
        <label className="field">
          <span>Godziny</span>
          <RefInput
            inputMode="decimal"
            value={hours}
            onChange={(e) => setHours(e.target.value)}
            placeholder="np. 1,5"
            ref={focusOnMount}
          />
        </label>
        <label className="field">
          <span>Dzień</span>
          <Input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      {caps.activities && (
        <Select
          label="Aktywność"
          items={activities.map((a) => ({ id: a.id, label: a.name }))}
          selectedKey={activity}
          onSelectionChange={(k) => setActivity(String(k))}
        />
      )}
      <label className="field">
        <span>Komentarz{task.trackerKind === 'gitlab' ? ' (podsumowanie)' : ''}</span>
        <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Co zostało zrobione" />
      </label>
      {task.trackerKind === 'gitlab' && (
        <span className="tiny muted">GitLab zapisuje czas bez daty — liczy się dzień zapisu.</span>
      )}
    </Modal>
  )
}

export function TaskActions({
  task,
  onChanged,
  onStart
}: {
  task: Task
  onChanged: () => Promise<void>
  onStart: () => void
}) {
  const [caps, setCaps] = useState<TrackerCapabilities>()
  const [statuses, setStatuses] = useState<TrackerOption[]>()
  const [busy, setBusy] = useState<string>()
  const [dialog, setDialog] = useState<'comment' | 'time'>()
  const local = task.trackerKind === 'local'
  const tracker = KIND_NAME[task.trackerKind] || 'Ten tracker'

  useEffect(() => {
    setCaps(undefined)
    setStatuses(undefined)
    if (local) return
    void api.trackerCapabilities(task.trackerId).then(setCaps, () => undefined)
    void api.taskStatuses(task.trackerId, task.key).then(setStatuses, () => setStatuses([]))
  }, [task.trackerId, task.key, task.status, local])

  const run = (what: string, fn: () => Promise<unknown>, ok: string) =>
    attempt(async () => {
      setBusy(what)
      try {
        await fn()
        await onChanged()
      } finally {
        setBusy(undefined)
      }
    }, ok)

  const current = statuses?.find((s) => s.current)
  const no = (what: string) => `${tracker} nie obsługuje tej akcji w Skribly (${what}).`

  return (
    <div className="row wrap" style={{ gap: 6 }}>
      <Button onPress={onStart}>
        <Play /> Zacznij z agentem
      </Button>
      {!local && (
        <>
          <Gate ok={!!caps?.statuses} why={caps ? no('status') : 'Wczytywanie…'}>
            <span title="Zmień status (w Jirze — przejście przepływu pracy)">
              <Choice
                label="Status zadania"
                disabled={!caps?.statuses || !statuses?.length || !!busy}
                value={current?.id}
                placeholder={statuses ? task.status || 'Status' : 'Statusy…'}
                onChange={(id) => {
                  const next = statuses?.find((s) => s.id === id)
                  if (next && !next.current)
                    void run(
                      'status',
                      () => api.taskSetStatus(task.trackerId, task.key, next.id),
                      `Status ${task.key}: ${next.name}.`
                    )
                }}
                options={(statuses ?? []).map((s) => ({ value: s.id, label: s.name }))}
              />
            </span>
          </Gate>
          {busy === 'status' && <Spinner />}
          <Gate ok={!!caps?.assign} why={caps ? no('przypisanie') : 'Wczytywanie…'}>
            <Button
              variant="outline"
              isDisabled={!caps?.assign || !!busy}
              onPress={() =>
                void run(
                  'assign',
                  () => api.taskAssign(task.trackerId, task.key, 'me'),
                  `Przypisano ${task.key} do Ciebie.`
                )
              }
            >
              {busy === 'assign' ? <Spinner /> : <UserCheck />} Przypisz do mnie
            </Button>
          </Gate>
          {task.assignee && caps?.assign && (
            <IconButton
              label="Zdejmij przypisanie"

              isDisabled={!!busy}
              onPress={() =>
                void run(
                  'unassign',
                  () => api.taskAssign(task.trackerId, task.key, null),
                  `Zdjęto przypisanie z ${task.key}.`
                )
              }
            >
              {busy === 'unassign' ? <Spinner /> : <UserMinus />}
            </IconButton>
          )}
          <Gate ok={!!caps?.comment} why={caps ? no('komentarze') : 'Wczytywanie…'}>
            <Button variant="outline" isDisabled={!caps?.comment} onPress={() => setDialog('comment')}>
              <MessageSquarePlus /> Komentarz
            </Button>
          </Gate>
          <Gate
            ok={!!caps?.logTime}
            why={caps ? `${tracker} nie ma rejestracji czasu dostępnej przez API.` : 'Wczytywanie…'}
          >
            <Button variant="outline" isDisabled={!caps?.logTime} onPress={() => setDialog('time')}>
              <Clock /> Zaloguj czas
            </Button>
          </Gate>
        </>
      )}
      {task.url && (
        <Button variant="outline" onPress={() => void api.openExternal(task.url)}>
          <ExternalLink /> Otwórz w trackerze
        </Button>
      )}
      {dialog === 'comment' && (
        <CommentModal task={task} onClose={() => setDialog(undefined)} onDone={() => void onChanged()} />
      )}
      {dialog === 'time' && caps && (
        <LogTimeModal task={task} caps={caps} onClose={() => setDialog(undefined)} onDone={() => void onChanged()} />
      )}
    </div>
  )
}

export function NewTaskModal({
  accounts,
  onClose,
  onCreated
}: {
  accounts: TrackerAccount[]
  onClose: () => void
  onCreated: (task: Task, start: boolean) => void
}) {
  const { projects, projectId } = useApp()
  const project = projects.find((p) => p.id === projectId)
  const usable = accounts.filter((a) => a.hasSecret)
  const [trackerId, setTrackerId] = useState(
    usable.find((a) => a.id === project?.config.trackerId)?.id || usable[0]?.id || ''
  )
  const [places, setPlaces] = useState<TrackerProject[]>()
  const [place, setPlace] = useState('')
  const [caps, setCaps] = useState<TrackerCapabilities>()
  const [meta, setMeta] = useState<TrackerCreateMeta>()
  const [type, setType] = useState('')
  const [priority, setPriority] = useState('')
  const [labels, setLabels] = useState<string[]>([])
  const [freeLabels, setFreeLabels] = useState('')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [start, setStart] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const account = usable.find((a) => a.id === trackerId)

  useEffect(() => {
    if (!trackerId) return
    setPlaces(undefined)
    setMeta(undefined)
    setError('')
    void api.trackerCapabilities(trackerId).then(setCaps, () => undefined)
    api.trackerProjects(trackerId, projectId).then(
      (list) => {
        setPlaces(list)
        const configured =
          project?.config.trackerId === trackerId ? project.config.trackerProject?.toLowerCase() : undefined
        const pick =
          list.find((p) => configured && [p.id, p.key].some((v) => v?.toLowerCase() === configured)) ||
          list.find((p) => p.suggested) ||
          list[0]
        setPlace(pick?.id || '')
        return pick
      },
      (e) => (setPlaces([]), setError((e as Error).message))
    )
  }, [trackerId, projectId])

  useEffect(() => {
    setMeta(undefined)
    setLabels([])
    if (!trackerId || !place) return
    void api.trackerCreateMeta(trackerId, place).then(
      (m) => {
        setMeta(m)
        setType((m.types.find((t) => t.current) || m.types[0])?.id || '')
        setPriority(m.priorities.find((p) => p.current)?.id || '')
        return m
      },
      () => setMeta({ types: [], priorities: [], labels: [] })
    )
  }, [trackerId, place])

  const create = async () => {
    setBusy(true)
    setError('')
    try {
      const all = [
        ...labels,
        ...freeLabels
          .split(',')
          .map((l) => l.trim())
          .filter(Boolean)
      ]
      const task = await api.taskCreate({
        trackerId,
        project: place,
        title: title.trim(),
        description: text,
        type: type || undefined,
        priority: priority || undefined,
        labels: all.length ? all : undefined
      })
      useApp.getState().toast('ok', `Utworzono ${task.key}: ${task.title}.`)
      onCreated(task, start)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Nowe zadanie w trackerze"
      wide
      onClose={onClose}
      footer={
        <>
          <Checkbox style={{ marginInlineEnd: 'auto' }} isSelected={start} onChange={setStart}>
            Od razu zacznij z agentem
          </Checkbox>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!title.trim() || !place || busy} onPress={() => void create()}>
            {busy ? <Spinner /> : <Plus />} Utwórz
          </Button>
        </>
      }
    >
      {!usable.length ? (
        <p className="muted">Najpierw połącz tracker w Ustawieniach → Trackery zadań.</p>
      ) : (
        <>
          <div className="grid cols-2" style={{ gap: 10 }}>
            <Select
              label="Konto trackera"
              items={usable.map((a) => ({ id: a.id, label: `${a.name} · ${KIND_NAME[a.kind]}` }))}
              selectedKey={trackerId}
              onSelectionChange={(k) => setTrackerId(String(k))}
            />
            <Select
              label={account?.kind === 'github' ? 'Repozytorium' : account?.kind === 'linear' ? 'Zespół' : 'Projekt'}
              items={
                places
                  ? places.map((p) => ({ id: p.id, label: `${p.suggested ? '★ ' : ''}${p.name}` }))
                  : [{ id: '', label: 'Wczytywanie…' }]
              }
              selectedKey={place}
              isDisabled={!places}
              onSelectionChange={(k) => setPlace(String(k))}
            />
            {caps?.types && !!meta?.types.length && (
              <Select
                label="Typ"
                items={meta.types.map((t) => ({ id: t.id, label: t.name }))}
                selectedKey={type}
                onSelectionChange={(k) => setType(String(k))}
              />
            )}
            {caps?.priority && !!meta?.priorities.length && (
              <Select
                label="Priorytet"
                items={[{ id: '', label: 'Domyślny' }, ...meta.priorities.map((p) => ({ id: p.id, label: p.name }))]}
                selectedKey={priority}
                onSelectionChange={(k) => setPriority(String(k))}
              />
            )}
          </div>
          <label className="field">
            <span>Tytuł</span>
            <RefInput
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="np. Poprawić sugestie w wyszukiwarce"
              ref={focusOnMount}
            />
          </label>
          <div className="field">
            <span>Opis (Markdown)</span>
            <MarkdownField
              value={text}
              onChange={setText}
              placeholder="Co ma być zrobione, gdzie szukać, kryteria akceptacji…"
            />
          </div>
          {caps?.labels && (
            <div className="field">
              <span>Etykiety</span>
              {!!meta?.labels.length && (
                <div className="row wrap" style={{ gap: 4 }}>
                  {meta.labels.map((l) => (
                    <ToggleButton
                      key={l.id}
                      size="sm"
                      isSelected={labels.includes(l.id)}
                      onChange={(on) => setLabels((all) => (on ? [...all, l.id] : all.filter((x) => x !== l.id)))}
                    >
                      {l.name}
                    </ToggleButton>
                  ))}
                </div>
              )}
              {account?.kind !== 'linear' && (
                <Input
                  value={freeLabels}
                  onChange={(e) => setFreeLabels(e.target.value)}
                  placeholder={meta?.labels.length ? 'Inne etykiety, po przecinku' : 'Etykiety po przecinku'}
                />
              )}
            </div>
          )}
          {error && (
            <div className="card flat small" style={{ color: 'var(--danger)', whiteSpace: 'pre-wrap' }}>
              {error}
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
