/*
 * This component renders visual pipelines, their steps, and pipeline execution controls.
 * The renderer uses it to design workflows and monitor their runs. A step can ask the person a question with choices,
 * wait for an answer, or be withdrawn; waiting questions are listed in one place. A step or the whole pipeline can name
 * a concurrency pool so only a few of that kind of work run at once. A run can carry tags and a subject (a task, a pull
 * request or a session) so it can be found from them. A schedule can start an agent, a pipeline or a task stage at a
 * set time, or when a new issue or pull request appears, only while the app is open. Steps that change the same files
 * are named before a run (ParallelWriters) and, while they work, marked with the warning the sessions have.
 */

import {
  Background,
  Controls,
  Handle,
  MarkerType,
  NodeResizer,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeChangeset,
  type NodeProps
} from '@xyflow/react'
import '@xyflow/react/style.css'
import {
  CheckCircle2,
  CircleDashed,
  Copy,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Square,
  Timer,
  Trash2,
  Workflow,
  XCircle,
  Tag,
  CircleHelp
} from 'lucide-react'
import { forkTitle } from '@shared/chat-fork'
import { parseQuestion, type WaitingPipelineQuestion } from '@shared/pipeline-questions'
import { groupByLabel, matchesLabel, pipelineItemKey } from '@shared/labels'
import { pipelineWorkId } from '@shared/pipeline-writers'
import { filterRuns, parseSubject, parseTags, subjectLabel, type RunSubjectKind } from '@shared/run-links'
import type { AppSchedule, ScheduleActionKind, ScheduleTriggerKind } from '@shared/app-schedule'
import { scheduleExamples, type ScheduleExample } from '@shared/schedule-examples'

const EXAMPLE_TEXT: Record<string, string> = {
  'Poranne podsumowanie zmian': 'Poranne podsumowanie zmian',
  'Podsumuj zmiany w tym projekcie z ostatniego dnia i wypisz, co wymaga mojej uwagi.':
    'Podsumuj zmiany w tym projekcie z ostatniego dnia i wypisz, co wymaga mojej uwagi.',
  'Przegląd nowego pull requesta': 'Przegląd nowego pull requesta',
  'Przejrzyj nowy pull request: znajdź błędy, braki w testach i ryzyka. Nie zmieniaj kodu.':
    'Przejrzyj nowy pull request: znajdź błędy, braki w testach i ryzyka. Nie zmieniaj kodu.',
  'Wstępna analiza nowego zgłoszenia': 'Wstępna analiza nowego zgłoszenia',
  'Przeanalizuj nowe zgłoszenie: odtwórz problem, jeśli się da, i zaproponuj przyczynę oraz plan naprawy.':
    'Przeanalizuj nowe zgłoszenie: odtwórz problem, jeśli się da, i zaproponuj przyczynę oraz plan naprawy.',
  'Nocny potok': 'Nocny potok'
}
const exampleText = (text: string): string => tr(EXAMPLE_TEXT[text] ?? text)
import { TASK_STAGES } from '@shared/task-stages'
import {
  ItemLabels,
  LabelButton,
  LabelFilterBar,
  LabelManager,
  useLabelMenu,
  useProjectLabels
} from '../components/Labels'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AgentId, LimitHold, Pipeline, PipelineRun, PipelineStep, StepStatus } from '@shared/types'
import {
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  discardPendingSave,
  GRID,
  isArrowKey,
  layoutOf,
  MIN_HEIGHT,
  MIN_WIDTH,
  nudge,
  resetLayout,
  setStepPosition,
  setStepRect,
  type Rect
} from '@shared/pipeline-layout'
import { PipelineCostNotice, RunUsage } from '../components/CostNotice'
import { AgentAvatar, AGENT_NAMES, Choice, Empty, Markdown, Modal, Spinner } from '../components/ui'
import { api, on } from '../lib/api'
import { LimitHoldBar } from '../components/LimitHoldBar'
import { ParallelWriters } from '../components/ParallelWriters'
import { SessionWarningBar, SessionWarningMark } from '../components/SessionWarnings'
import { ago } from '../lib/format'
import { tr } from '../i18n/current'
import { attempt, useApp } from '../store/app'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Checkbox, Input, Select } from '@skribly/ui/forms'

const NO_SUBJECT = 'none'

type StepData = {
  step: PipelineStep
  status?: StepStatus
  hold?: LimitHold
  workId?: string
  selected: boolean
  onResized?: (id: string, rect: Rect) => void
}

const STATUS_ICON: Record<StepStatus, React.ReactNode> = {
  pending: <CircleDashed size={14} color="var(--muted)" />,
  running: <Spinner />,
  done: <CheckCircle2 size={14} color="var(--ok)" />,
  failed: <XCircle size={14} color="var(--danger)" />,
  skipped: <CircleDashed size={14} color="var(--muted)" />,
  waiting: <CircleHelp size={14} color="var(--accent)" />
}

const stepStatusIcon = (status: StepStatus, hold?: LimitHold): React.ReactNode =>
  status === 'waiting' && hold ? <Timer size={14} color="var(--warn)" /> : STATUS_ICON[status]

function StepNode({ data, selected: picked }: NodeProps<Node<StepData>>) {
  const { step, status, hold, workId, selected } = data
  const [open, setOpen] = useState(false)
  return (
    <div
      className={`step-node ${status || ''} ${open ? 'open' : ''}`}
      style={selected ? { outline: '2px solid var(--accent)', outlineOffset: 2 } : undefined}
      onDoubleClick={() => setOpen(!open)}
      title="Dwuklik rozwija całe polecenie. Przeciągnij węzeł, żeby go przesunąć, a krawędź, żeby zmienić rozmiar. Strzałki przesuwają, Shift ze strzałkami zmienia rozmiar."
    >
      <NodeResizer
        isVisible={picked || selected}
        minWidth={MIN_WIDTH}
        minHeight={MIN_HEIGHT}
        onResizeEnd={(_, p) => data.onResized?.(step.id, { x: p.x, y: p.y, width: p.width, height: p.height })}
        lineStyle={{ borderColor: 'var(--accent)' }}
        handleStyle={{ width: 8, height: 8, borderRadius: 2, background: 'var(--accent)' }}
      />
      <Handle type="target" position={Position.Left} style={{ opacity: 0 }} />
      <div className="head">
        <AgentAvatar id={step.agent} size={20} />
        <div className="grow">
          <div style={{ fontWeight: 650 }}>{step.role}</div>
          <div className="tiny muted">
            {AGENT_NAMES[step.agent]} · {step.allowEdits ? 'zmienia pliki' : 'tylko czyta'}
          </div>
        </div>
        {workId && <SessionWarningMark id={workId} />}
        {status && stepStatusIcon(status, hold)}
      </div>
      <div className="step-body">{step.prompt}</div>
      <Handle type="source" position={Position.Right} style={{ opacity: 0 }} />
    </div>
  )
}

const nodeTypes = { step: StepNode }

const FLOW_LABELS = {
  'controls.ariaLabel': 'Sterowanie widokiem grafu',
  'controls.zoomIn.ariaLabel': 'Przybliż graf',
  'controls.zoomOut.ariaLabel': 'Oddal graf',
  'controls.fitView.ariaLabel': 'Dopasuj graf do okna',
  'node.a11yDescription.default':
    'Strzałki przesuwają krok o jedną kratkę, Shift ze strzałkami zmienia jego rozmiar, Enter pokazuje szczegóły.',
  'node.a11yDescription.keyboardDisabled':
    'Strzałki przesuwają krok o jedną kratkę, Shift ze strzałkami zmienia jego rozmiar, Enter pokazuje szczegóły.',
  'handle.ariaLabel': 'Połączenie kroku'
}

const statusOf = (run: PipelineRun | undefined, id: string): StepStatus | undefined =>
  run?.steps.find((r) => r.stepId === id)?.status

const holdOf = (run: PipelineRun | undefined, id: string): LimitHold | undefined =>
  run?.steps.find((r) => r.stepId === id)?.hold

const workOf = (run: PipelineRun | undefined, id: string): string | undefined => run && pipelineWorkId(run.id, id)

function buildNodes(
  p: Pipeline,
  run: PipelineRun | undefined,
  selected: string | undefined,
  onResized: StepData['onResized'],
  prev: Node<StepData>[]
): Node<StepData>[] {
  const layout = layoutOf(p)
  return p.steps.map((step) => {
    const at = layout[step.id]
    const old = prev.find((n) => n.id === step.id)
    return {
      id: step.id,
      type: 'step',
      position: { x: at.x, y: at.y },
      width: at.width ?? DEFAULT_WIDTH,
      height: at.height ?? DEFAULT_HEIGHT,
      ...(old?.measured ? { measured: old.measured } : {}),
      selected: old?.selected,
      ariaLabel: `${step.role} (${AGENT_NAMES[step.agent]})`,
      domAttributes: { 'aria-describedby': 'flow-keys-hint' },
      data: {
        step,
        status: statusOf(run, step.id),
        hold: holdOf(run, step.id),
        workId: workOf(run, step.id),
        selected: selected === step.id,
        onResized
      }
    }
  })
}

function buildEdges(p: Pipeline, run?: PipelineRun): Edge[] {
  const stages = [...new Set(p.steps.map((s) => s.stage))].toSorted((a, b) => a - b)
  const edges: Edge[] = []
  stages.forEach((stage, col) => {
    const steps = p.steps.filter((s) => s.stage === stage)
    const next = p.steps.filter((s) => s.stage === stages[col + 1])
    for (const a of steps)
      for (const b of next)
        edges.push({
          id: `${a.id}-${b.id}`,
          source: a.id,
          target: b.id,
          animated: statusOf(run, b.id) === 'running',
          markerEnd: { type: MarkerType.ArrowClosed },
          style: { strokeWidth: 1.6 }
        })
  })
  return edges
}

const AGENT_IDS: AgentId[] = [
  'claude',
  'codex',
  'cursor',
  'gemini',
  'opencode',
  'copilot',
  'amp',
  'droid',
  'qwen',
  'goose',
  'crush',
  'kimi',
  'grok',
  'antigravity',
  'aider'
]

function Editor({ value, onClose, onSave }: { value: Pipeline; onClose: () => void; onSave: (p: Pipeline) => void }) {
  const [p, setP] = useState<Pipeline>(structuredClone(value))
  const update = (i: number, patch: Partial<PipelineStep>) =>
    setP({ ...p, steps: p.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  return (
    <Modal
      wide
      title="Potok"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={!p.name.trim() || !p.steps.length} onPress={() => onSave(p)}>
            Zapisz
          </Button>
        </>
      }
    >
      <div className="grid cols-2">
        <label className="field">
          <span>Nazwa</span>
          <Input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
        </label>
        <label className="field">
          <span>Opis</span>
          <Input value={p.description} onChange={(e) => setP({ ...p, description: e.target.value })} />
        </label>
        <label className="field">
          <span>Pula całego uruchomienia (opcjonalnie)</span>
          <Input
            value={p.pool ?? ''}
            onChange={(e) => setP(Object.assign({}, p, { pool: e.target.value || undefined }))}
            placeholder="np. wydania"
          />
        </label>
      </div>
      <p className="muted small">
        Kroki z tym samym numerem etapu pracują równolegle. Każdy krok dostaje cel, wyniki wcześniejszych etapów (plik
        handoff.md) i swoje polecenie.
      </p>
      <ParallelWriters steps={p.steps} onOrder={(steps) => setP({ ...p, steps })} />
      {p.steps.map((s, i) => (
        <div key={s.id} className="card flat col">
          <div className="row wrap">
            <label className="field" style={{ width: 70 }}>
              <span>Etap</span>
              <Input
                type="number"
                min={1}
                value={s.stage}
                onChange={(e) => update(i, { stage: Math.max(1, Number(e.target.value) || 1) })}
              />
            </label>
            <label className="field grow">
              <span>Rola</span>
              <Input value={s.role} onChange={(e) => update(i, { role: e.target.value })} />
            </label>
            <Select
              label="Agent"
              items={AGENT_IDS.map((a) => ({ id: a, label: AGENT_NAMES[a] }))}
              selectedKey={s.agent}
              onSelectionChange={(k) => update(i, { agent: String(k) as AgentId })}
            />
            <Checkbox
              style={{ marginTop: 18 }}
              isSelected={s.allowEdits}
              onChange={(checked) => update(i, { allowEdits: checked })}
            >
              zmienia pliki
            </Checkbox>
            <IconButton
              label="Usuń krok"
              variant="danger"
              size="sm"
              style={{ marginTop: 18 }}
              onPress={() => setP({ ...p, steps: p.steps.filter((_, j) => j !== i) })}
            >
              <Trash2 />
            </IconButton>
          </div>
          <label className="field">
            <span>Pula kroku (opcjonalnie)</span>
            <Input
              value={s.pool ?? ''}
              onChange={(e) => update(i, { pool: e.target.value || undefined })}
              placeholder="np. budowa"
            />
          </label>
          <textarea
            className="sk-textarea"
            rows={3}
            value={s.prompt}
            onChange={(e) => update(i, { prompt: e.target.value })}
          />
          <Checkbox
            isSelected={!!s.question}
            onChange={(asked) =>
              update(i, {
                question: asked
                  ? parseQuestion({ prompt: s.prompt || s.role, choices: s.question?.choices || ['Tak', 'Nie'] })
                  : undefined
              })
            }
          >
            Pytanie do osoby
          </Checkbox>
          {s.question ? (
            <>
              <label className="field">
                <span>Odpowiedzi (każda w osobnej linii)</span>
                <textarea
                  className="sk-textarea"
                  rows={3}
                  value={s.question.choices.join('\n')}
                  onChange={(e) =>
                    update(i, {
                      question: parseQuestion({
                        ...s.question,
                        prompt: s.prompt || s.question?.prompt || s.role,
                        choices: e.target.value
                      })
                    })
                  }
                />
              </label>
              <Checkbox
                isSelected={s.question.reasonRequired === true}
                onChange={(required) =>
                  update(i, {
                    question: parseQuestion({
                      ...s.question,
                      prompt: s.prompt || s.question?.prompt || s.role,
                      reasonRequired: required
                    })
                  })
                }
              >
                Wymagaj uzasadnienia
              </Checkbox>
            </>
          ) : null}
        </div>
      ))}
      <Button
        variant="outline"
        onPress={() =>
          setP({
            ...p,
            steps: [
              ...p.steps,
              {
                id: `k${Date.now().toString(36)}`,
                agent: 'claude',
                role: 'Nowy krok',
                stage: (p.steps.at(-1)?.stage || 0) + 1,
                allowEdits: false,
                prompt: ''
              }
            ]
          })
        }
      >
        <Plus /> Dodaj krok
      </Button>
    </Modal>
  )
}

function triggerLabel(schedule: AppSchedule): string {
  if (schedule.trigger.kind === 'at') {
    return `${tr('Raz, o wskazanej chwili')}: ${new Date(schedule.trigger.at).toLocaleString()}`
  }
  if (schedule.trigger.kind === 'daily') return `${tr('Codziennie o godzinie')} ${schedule.trigger.time}`
  if (schedule.trigger.kind === 'new-issue') return tr('Gdy pojawi się nowe zgłoszenie')
  return tr('Gdy pojawi się nowy pull request')
}

function gateLabel(schedule: AppSchedule): string {
  const last = schedule.lastGate
  if (!last) return tr('Skrypt sprawdzający jeszcze nie działał')
  const when = new Date(last.at).toLocaleString()
  if (last.result === 'work') return `${tr('Skrypt znalazł pracę')}: ${when}`
  if (last.result === 'idle') return `${tr('Skrypt nie znalazł pracy')}: ${when}`
  return `${tr('Skrypt nie zadziałał')}: ${when}`
}

function SchedulePanel({ projectId, pipelines }: { projectId?: string; pipelines: Pipeline[] }): React.JSX.Element {
  const [list, setList] = useState<AppSchedule[]>([])
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [trigger, setTrigger] = useState<ScheduleTriggerKind>('daily')
  const [time, setTime] = useState('09:00')
  const [at, setAt] = useState('')
  const [action, setAction] = useState<ScheduleActionKind>('pipeline')
  const [pipelineId, setPipelineId] = useState(pipelines[0]?.id || '')
  const [goal, setGoal] = useState('')
  const [agent, setAgent] = useState<AgentId>('claude')
  const [prompt, setPrompt] = useState('')
  const [gate, setGate] = useState('')
  const [taskKey, setTaskKey] = useState('')
  const [stage, setStage] = useState<Exclude<(typeof TASK_STAGES)[number]['id'], 'start'>>('review')

  const reload = useCallback(() => {
    void api
      .scheduleList()
      .then(setList)
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    reload()
    return on('schedule:list', setList)
  }, [reload])

  const useExample = (example: ScheduleExample) => {
    setName(exampleText(example.name))
    setTrigger(example.trigger)
    if (example.time) setTime(example.time)
    setAction(example.action)
    setPrompt(example.prompt ? exampleText(example.prompt) : '')
    setGoal(example.goal ? exampleText(example.goal) : '')
    if (example.action === 'pipeline' && !pipelineId && pipelines[0]) setPipelineId(pipelines[0].id)
    setOpen(true)
  }

  const save = () =>
    void attempt(async () => {
      if (!projectId) throw new Error('Wybierz projekt.')
      await api.scheduleSave({
        name,
        enabled: true,
        gate,
        trigger:
          trigger === 'at'
            ? { kind: 'at', at: at ? new Date(at).toISOString() : '' }
            : trigger === 'daily'
              ? { kind: 'daily', time }
              : { kind: trigger },
        action:
          action === 'pipeline'
            ? { kind: 'pipeline', projectId, pipelineId, goal }
            : action === 'agent'
              ? { kind: 'agent', projectId, agent, prompt }
              : { kind: 'task-stage', projectId, taskKey, stage, agent }
      })
      setOpen(false)
      setName('')
      setGoal('')
      setPrompt('')
      setGate('')
      setTaskKey('')
      reload()
    })

  return (
    <div style={{ padding: '0 6px 12px' }}>
      <div className="pane-head" style={{ border: 0, paddingLeft: 0 }}>
        <span className="grow">Harmonogram</span>
        <Button size="sm" variant="outline" onPress={() => setOpen((v) => !v)}>
          {open ? 'Anuluj' : 'Dodaj'}
        </Button>
      </div>
      <p className="tiny muted" style={{ margin: '0 0 8px' }}>
        Start tylko przy otwartym oknie aplikacji. Bez webhooków.
      </p>
      {!open && !list.length ? (
        <fieldset
          className="col"
          style={{ gap: 4, marginBottom: 8, border: 0, padding: 0, margin: 0 }}
          aria-label="Przykłady harmonogramów"
        >
          <span className="tiny muted">Zacznij od przykładu:</span>
          {scheduleExamples(pipelines.length > 0).map((example) => (
            <Button key={example.id} size="sm" variant="outline" onPress={() => useExample(example)}>
              {exampleText(example.name)}
            </Button>
          ))}
        </fieldset>
      ) : null}
      {open ? (
        <div className="card flat col" style={{ gap: 6, marginBottom: 8 }}>
          <Input placeholder="Nazwa (opcjonalnie)" value={name} onChange={(e) => setName(e.target.value)} />
          <Choice
            label="Wyzwalacz"
            className="choice-full"
            value={trigger}
            onChange={(value: ScheduleTriggerKind) => setTrigger(value)}
            options={[
              { value: 'daily', label: 'Codziennie o godzinie' },
              { value: 'at', label: 'Raz, o wskazanej chwili' },
              { value: 'new-issue', label: 'Gdy pojawi się nowe zgłoszenie' },
              { value: 'new-pull-request', label: 'Gdy pojawi się nowy pull request' }
            ]}
          />
          {trigger === 'daily' ? (
            <Input type="time" aria-label="Godzina" value={time} onChange={(e) => setTime(e.target.value)} />
          ) : trigger === 'at' ? (
            <Input type="datetime-local" aria-label="Termin" value={at} onChange={(e) => setAt(e.target.value)} />
          ) : null}
          <Choice
            label="Akcja"
            className="choice-full"
            value={action}
            onChange={(value: ScheduleActionKind) => setAction(value)}
            options={[
              { value: 'pipeline', label: 'Uruchom potok' },
              { value: 'agent', label: 'Uruchom agenta' },
              { value: 'task-stage', label: 'Etap zadania' }
            ]}
          />
          {action === 'pipeline' ? (
            <>
              <Choice
                label="Potok"
                className="choice-full"
                value={pipelineId || undefined}
                onChange={setPipelineId}
                options={pipelines.map((item) => ({ value: item.id, label: item.name }))}
              />
              <Input placeholder="Cel potoku" value={goal} onChange={(e) => setGoal(e.target.value)} />
            </>
          ) : (
            <Choice
              label="Agent"
              className="choice-full"
              value={agent}
              onChange={(value: AgentId) => setAgent(value)}
              options={AGENT_IDS.map((id) => ({ value: id, label: AGENT_NAMES[id] }))}
            />
          )}
          {action === 'agent' ? (
            <Input
              placeholder="Polecenie dla agenta (opcjonalnie)"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
            />
          ) : null}
          {action === 'task-stage' ? (
            <>
              <Input
                placeholder="Klucz zadania, np. SKR-1"
                value={taskKey}
                onChange={(e) => setTaskKey(e.target.value)}
              />
              <Choice
                label="Etap"
                className="choice-full"
                value={stage}
                onChange={(value: typeof stage) => setStage(value)}
                options={TASK_STAGES.filter((item) => item.id !== 'start').map((item) => ({
                  value: item.id as typeof stage,
                  label: item.label
                }))}
              />
            </>
          ) : null}
          <Input
            aria-label="Skrypt sprawdzający"
            aria-describedby="schedule-gate-hint"
            placeholder="Skrypt sprawdzający, np. ./scripts/has-work.sh (opcjonalnie)"
            value={gate}
            onChange={(e) => setGate(e.target.value)}
          />
          <p id="schedule-gate-hint" className="tiny muted" style={{ margin: 0 }}>
            Działa przed startem, w folderze projektu. Kod wyjścia 0: jest praca, agent rusza. Kod 1: nie ma pracy, nic
            nie rusza i nie zużywa tokenów.
          </p>
          <Button size="sm" onPress={() => save()}>
            Zapisz harmonogram
          </Button>
        </div>
      ) : null}
      {list.map((item) => {
        const title = item.name || triggerLabel(item)
        return (
          <div key={item.id} className="col" style={{ gap: 4, marginBottom: 6 }}>
            <div className="row" style={{ gap: 6, alignItems: 'flex-start' }}>
              <div className="grow">
                <div className="ellipsis">{title}</div>
                <div className="meta">{item.name ? triggerLabel(item) : item.action.kind}</div>
                {item.gate ? (
                  <div className="tiny muted" title={item.gate}>
                    {gateLabel(item)}
                  </div>
                ) : null}
              </div>
              <Button
                size="sm"
                variant="outline"
                onPress={() =>
                  void attempt(async () => {
                    await api.scheduleSave(Object.assign({}, item, { enabled: !item.enabled }))
                    reload()
                  })
                }
              >
                {item.enabled ? 'Wstrzymaj' : 'Włącz'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onPress={() =>
                  void attempt(async () => {
                    await api.scheduleRemove(item.id)
                    reload()
                  })
                }
              >
                Usuń
              </Button>
            </div>
            {item.hold ? (
              <LimitHoldBar hold={item.hold} target={{ kind: 'schedule', id: item.id }} itemName={title} />
            ) : null}
          </div>
        )
      })}
      {!list.length && !open ? <div className="muted small">Brak zaplanowanych uruchomień.</div> : null}
    </div>
  )
}

export default function Pipelines() {
  const { projectId, projects, agents } = useApp()
  const themeType = useApp((s) => s.theme.type)
  const [list, setList] = useState<Pipeline[]>([])
  const { labels } = useProjectLabels()
  const labelMenu = useLabelMenu()
  const [labelFilter, setLabelFilter] = useState('')
  const [grouped, setGrouped] = useState(false)
  const [managing, setManaging] = useState(false)
  const [runs, setRuns] = useState<PipelineRun[]>([])
  const [active, setActive] = useState<string>()
  const [goal, setGoal] = useState('')
  const [subjectKind, setSubjectKind] = useState<RunSubjectKind | ''>('')
  const [subjectId, setSubjectId] = useState('')
  const [tagDraft, setTagDraft] = useState('')
  const [runQuery, setRunQuery] = useState('')
  const [runId, setRunId] = useState<string>()
  const [step, setStep] = useState<string>()
  const [editing, setEditing] = useState<Pipeline>()
  const [waiting, setWaiting] = useState<WaitingPipelineQuestion[]>([])
  const [reason, setReason] = useState('')

  const refreshWaiting = useCallback(() => {
    void api
      .pipelineWaiting()
      .then(setWaiting)
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    void api.pipelinesList().then((l) => (setList(l), setActive((a) => a || l[0]?.id)))
    void api.pipelineRuns().then(setRuns)
    refreshWaiting()
    return on('pipeline:update', (r) => {
      setRuns((all) => [r, ...all.filter((x) => x.id !== r.id)])
      refreshWaiting()
    })
  }, [refreshWaiting])

  const focusWork = useApp((s) => s.focusPipelineWork)
  useEffect(() => {
    const target = focusWork && runs.find((r) => r.id === focusWork.runId)
    if (!target) return
    setActive(target.pipelineId)
    setRunId(target.id)
    setStep(focusWork.stepId)
    useApp.getState().set({ focusPipelineWork: undefined })
    const node = `.react-flow__node[data-id="${CSS.escape(focusWork.stepId)}"]`
    setTimeout(() => document.querySelector<HTMLElement>(node)?.focus(), 200)
  }, [focusWork, runs])

  const pipeline = list.find((p) => p.id === active)
  const run = runs.find((r) => r.id === runId) || runs.find((r) => r.pipelineId === active && r.status === 'running')
  const shownRun = pipeline && run?.pipelineId === pipeline.id ? run : undefined
  const edges = useMemo(() => (pipeline ? buildEdges(pipeline, shownRun) : []), [pipeline, shownRun])
  const missing = pipeline
    ? [...new Set(pipeline.steps.map((s) => s.agent))].filter((a) => !agents.find((x) => x.id === a)?.installed)
    : []
  const stepRun = run?.steps.find((s) => s.stepId === step)

  const listRef = useRef<Pipeline[]>([])
  const pending = useRef(new Map<string, Pipeline>())
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [note, setNote] = useState('')
  useEffect(() => {
    listRef.current = list
  }, [list])
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    const batch = [...pending.current.values()]
    pending.current.clear()
    for (const p of batch) void attempt(() => api.pipelineSave(p))
  }, [])
  useEffect(() => flush, [flush])
  const commit = useCallback(
    (next: Pipeline) => {
      listRef.current = listRef.current.map((p) => (p.id === next.id ? next : p))
      setList(listRef.current)
      pending.current.set(next.id, next)
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, 300)
    },
    [flush]
  )
  const activeRef = useRef(active)
  useEffect(() => {
    activeRef.current = active
  }, [active])
  const latest = useCallback(() => listRef.current.find((p) => p.id === activeRef.current), [])
  const sayMoved = useCallback(
    (id: string, x: number, y: number) =>
      setNote(`${tr('Przesunięto krok')} ${latest()?.steps.find((s) => s.id === id)?.role ?? ''}: x ${x}, y ${y}`),
    [latest]
  )
  const sayResized = useCallback(
    (id: string, width: number, height: number) =>
      setNote(
        `${tr('Zmieniono rozmiar kroku')} ${latest()?.steps.find((s) => s.id === id)?.role ?? ''}: ${tr('szerokość')} ${width}, ${tr('wysokość')} ${height}`
      ),
    [latest]
  )
  const onResized = useCallback(
    (id: string, rect: Rect) => {
      const p = latest()
      if (!p) return
      const layout = setStepRect(p.layout, id, rect)
      commit({ ...p, layout })
      sayResized(id, layout[id].width ?? rect.width, layout[id].height ?? rect.height)
    },
    [commit, latest, sayResized]
  )

  const [nodes, setNodes] = useState<Node<StepData>[]>([])
  const [built, setBuilt] = useState<Pipeline>()
  if (built !== pipeline) {
    setBuilt(pipeline)
    setNodes((prev) => (pipeline ? buildNodes(pipeline, shownRun, step, onResized, prev) : []))
  }
  useEffect(() => {
    setNodes((prev) =>
      prev.map((n) => ({
        ...n,
        data: {
          ...n.data,
          status: statusOf(shownRun, n.id),
          hold: holdOf(shownRun, n.id),
          workId: workOf(shownRun, n.id),
          selected: step === n.id
        }
      }))
    )
  }, [shownRun, step])
  const onNodesChange = useCallback(
    (changes: NodeChangeset<Node<StepData>>) => setNodes((prev) => changes.applyTo(prev)),
    []
  )

  const onDragStop = (_: unknown, __: Node, dragged: Node[]) => {
    const p = latest()
    if (!p) return
    let layout = p.layout
    for (const n of dragged) layout = setStepPosition(layout, n.id, n.position.x, n.position.y)
    commit({ ...p, layout })
    const first = dragged[0]
    if (first && layout) sayMoved(first.id, layout[first.id].x, layout[first.id].y)
  }
  const onFlowKeyDown = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement
    const id = el.classList.contains('react-flow__node') ? el.dataset.id : undefined
    const p = latest()
    if (!id || !p) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      setStep(id)
      return
    }
    if (!isArrowKey(e.key)) return
    e.preventDefault()
    const at = layoutOf(p)[id]
    if (!at) return
    const measured = nodes.find((n) => n.id === id)?.measured
    const rect: Rect = {
      x: at.x,
      y: at.y,
      width: at.width ?? measured?.width ?? DEFAULT_WIDTH,
      height: at.height ?? measured?.height ?? DEFAULT_HEIGHT
    }
    const next = nudge(rect, e.key, e.shiftKey)
    if (e.shiftKey) {
      const layout = setStepRect(p.layout, id, next)
      commit({ ...p, layout })
      sayResized(id, next.width, next.height)
    } else {
      commit({ ...p, layout: setStepPosition(p.layout, id, next.x, next.y) })
      sayMoved(id, next.x, next.y)
    }
  }
  const reset = () => {
    const p = latest()
    if (!p?.layout) return
    commit(resetLayout(p))
    setNote(tr('Przywrócono układ potoku'))
  }

  const start = () =>
    attempt(async () => {
      if (!pipeline || !projectId) return
      const r = await api.pipelineRun({
        pipelineId: pipeline.id,
        projectId,
        goal,
        tags: parseTags(tagDraft),
        subject: parseSubject({ kind: subjectKind, id: subjectId })
      })
      setRuns((all) => [r, ...all.filter((x) => x.id !== r.id)])
      setRunId(r.id)
    }, 'Potok ruszył. Postęp widać na grafie; Skribly powiadomi o końcu.')
  const resume = (id: string) =>
    attempt(async () => {
      const r = await api.pipelineResume(id)
      setRuns((all) => [r, ...all.filter((x) => x.id !== r.id)])
      setRunId(r.id)
    }, 'Potok wznowiony od etapu, który się nie skończył.')
  const save = (p: Pipeline) =>
    attempt(async () => {
      flush()
      await api.pipelineSave(p)
      const l = await api.pipelinesList()
      setList(l)
      setActive(p.id)
      setEditing(undefined)
    }, 'Zapisano potok.')

  const renderGrouped = <T,>(items: T[], keyOf: (item: T) => string, row: (item: T) => React.ReactNode) =>
    grouped
      ? groupByLabel(labels, items, keyOf).map((g) => (
          <section key={g.id} aria-label={g.name || 'Bez etykiety'}>
            <div className="meta" style={{ padding: '6px 6px 2px', fontWeight: 600 }}>
              {g.name || 'Bez etykiety'} ({g.items.length})
            </div>
            {g.items.map(row)}
          </section>
        ))
      : items.map(row)

  return (
    <div className="view flush">
      <div className="split pipelines-split">
        <div className="pane side">
          <div className="pane-head">
            <Workflow size={14} /> <span className="grow">Potoki</span>
            <IconButton label="Etykiety projektu" size="sm" onPress={() => setManaging(true)}>
              <Tag />
            </IconButton>
            <IconButton
              label="Nowy potok"
              size="sm"

              onPress={() =>
                setEditing({ id: `p${Date.now().toString(36)}`, name: 'Nowy potok', description: '', steps: [] })
              }
            >
              <Plus />
            </IconButton>
          </div>
          <div style={{ padding: 6 }}>
            {(labels.defs.length > 0 || labelFilter) && (
              <LabelFilterBar
                labels={labels}
                filter={labelFilter}
                onFilter={setLabelFilter}
                grouped={grouped}
                onGroup={setGrouped}
                onManage={() => setManaging(true)}
              />
            )}
            {renderGrouped(
              list.filter((p) => matchesLabel(labels, pipelineItemKey(p.id), labelFilter)),
              (p) => pipelineItemKey(p.id),
              (p) => (
                <div
                  key={p.id}
                  className="row"
                  style={{ gap: 2, alignItems: 'stretch' }}
                  onContextMenu={labelMenu.onContextMenu(pipelineItemKey(p.id))}
                >
                  <button
                    type="button"
                    aria-labelledby={`pl-${p.id}-name pl-${p.id}-desc`}
                    className={`list-item as-button grow ${p.id === active ? 'active' : ''}`}
                    aria-current={p.id === active ? 'true' : undefined}
                    onClick={() => (setActive(p.id), setStep(undefined), setRunId(undefined))}
                  >
                    <div className="grow">
                      <div id={`pl-${p.id}-name`} className="ellipsis" style={{ fontWeight: 600 }}>
                        {p.name}
                      </div>{' '}
                      <div id={`pl-${p.id}-desc`} className="meta" style={{ whiteSpace: 'normal' }}>
                        {p.description}
                      </div>
                      <div className="row" style={{ gap: 3, marginTop: 5 }}>
                        {[...new Set(p.steps.map((s) => s.agent))].map((a) => (
                          <AgentAvatar key={a} id={a} size={16} />
                        ))}
                      </div>
                      <ItemLabels labels={labels} itemKey={pipelineItemKey(p.id)} />
                    </div>
                  </button>
                  <LabelButton
                    itemKey={pipelineItemKey(p.id)}
                    openAt={labelMenu.openAt}
                    describedBy={`pl-${p.id}-name`}
                  />
                </div>
              )
            )}
          </div>
          {waiting.length ? (
            <div style={{ padding: '0 6px 10px' }}>
              <div className="pane-head" style={{ border: 0, paddingLeft: 0 }}>
                Pytania oczekujące
              </div>
              {waiting.map((item) => (
                <div key={`${item.runId}-${item.stepId}`} className="card flat col" style={{ marginBottom: 8 }}>
                  <div className="small">
                    {item.role || item.stepId}
                    {item.goal ? <span className="muted"> · {item.goal}</span> : null}
                  </div>
                  <div>{item.question.prompt}</div>
                  {item.question.links?.length ? (
                    <div className="muted small">{item.question.links.join(' · ')}</div>
                  ) : null}
                  <div className="row wrap" style={{ gap: 6 }}>
                    {item.question.choices.map((choice) => (
                      <Button
                        key={choice}
                        size="sm"
                        onPress={() =>
                          void attempt(async () => {
                            if (item.question.reasonRequired && !reason.trim()) {
                              throw new Error('Ten wybór wymaga uzasadnienia.')
                            }
                            await api.pipelineAnswer({
                              runId: item.runId,
                              stepId: item.stepId,
                              choice,
                              reason: reason.trim() || undefined
                            })
                            setReason('')
                            refreshWaiting()
                          })
                        }
                      >
                        {choice}
                      </Button>
                    ))}
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() =>
                        void attempt(async () => {
                          await api.pipelineWithdraw({ runId: item.runId, stepId: item.stepId })
                          refreshWaiting()
                        })
                      }
                    >
                      Wycofaj pytanie
                    </Button>
                  </div>
                  {item.question.reasonRequired ? (
                    <textarea
                      className="sk-textarea"
                      rows={2}
                      placeholder="Uzasadnienie"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          <div className="pane-head" style={{ border: 0 }}>
            Ostatnie uruchomienia
          </div>
          <div style={{ padding: '0 6px 8px' }}>
            <Input
              placeholder="Znajdź po zadaniu, PR-ze, sesji lub tagu"
              value={runQuery}
              onChange={(e) => setRunQuery(e.target.value)}
              aria-label="Znajdź uruchomienia"
            />
          </div>
          <div style={{ padding: '0 6px 10px' }}>
            {filterRuns(runs, { query: runQuery })
              .slice(0, 12)
              .map((r) => {
                const title = r.goal || list.find((p) => p.id === r.pipelineId)?.name || r.id
                return (
                  <div key={r.id} className="col" style={{ gap: 4 }}>
                    <button
                      type="button"
                      aria-labelledby={`run-${r.id}-goal run-${r.id}-meta`}
                      className={`list-item as-button ${run?.id === r.id ? 'active' : ''}`}
                      aria-current={run?.id === r.id ? 'true' : undefined}
                      onClick={() => (setActive(r.pipelineId), setRunId(r.id))}
                    >
                      <span
                        className={`status-dot ${r.status === 'running' && !r.hold ? 'working' : r.status === 'failed' ? 'exited' : r.status === 'done' ? '' : 'waiting'}`}
                        style={r.status === 'done' ? { background: 'var(--ok)' } : undefined}
                      />
                      <div className="grow">
                        <div id={`run-${r.id}-goal`} className="ellipsis">
                          {r.goal || list.find((p) => p.id === r.pipelineId)?.name}
                        </div>{' '}
                        <div id={`run-${r.id}-meta`} className="meta">
                          {projects.find((p) => p.id === r.projectId)?.name} · {ago(r.startedAt)}
                          {r.subject ? ` · ${subjectLabel(r.subject)}` : ''}
                          {r.tags?.length ? ` · ${r.tags.join(', ')}` : ''}
                        </div>
                      </div>
                    </button>
                    {r.hold ? (
                      <div style={{ padding: '0 6px 4px' }}>
                        <LimitHoldBar hold={r.hold} target={{ kind: 'pipeline', id: r.id }} itemName={title} />
                      </div>
                    ) : null}
                  </div>
                )
              })}
            {!runs.length && (
              <div className="muted small" style={{ padding: '0 8px' }}>
                Jeszcze nic nie uruchomiono.
              </div>
            )}
          </div>
          <SchedulePanel projectId={projectId} pipelines={list} />
        </div>

        <div className="pane" style={{ display: 'flex', flexDirection: 'column' }}>
          {pipeline ? (
            <>
              <div
                className="toolbar"
                style={{ padding: 10, borderBottom: '1px solid var(--border)', background: 'var(--panel)' }}
                data-tour="pipeline-run"
              >
                <div className="col grow" style={{ gap: 6 }}>
                  <Input
                    placeholder="Cel, np. „Dodaj eksport raportu do CSV z filtrami jak w widoku tabeli”"
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && goal.trim() && void start()}
                  />
                  <div className="row wrap" style={{ gap: 6 }}>
                    <Choice
                      label="Rodzaj powiązania"
                      value={subjectKind || NO_SUBJECT}
                      onChange={(value) => setSubjectKind(value === NO_SUBJECT ? '' : (value as RunSubjectKind))}
                      options={[
                        { value: NO_SUBJECT, label: 'Bez powiązania' },
                        { value: 'task', label: 'Zadanie' },
                        { value: 'pull-request', label: 'Pull request' },
                        { value: 'session', label: 'Sesja' }
                      ]}
                    />
                    {subjectKind ? (
                      <Input
                        className="grow"
                        placeholder={
                          subjectKind === 'pull-request'
                            ? 'Numer lub adres PR-a'
                            : subjectKind === 'task'
                              ? 'Klucz zadania, np. SKR-1'
                              : 'Identyfikator sesji'
                        }
                        value={subjectId}
                        onChange={(e) => setSubjectId(e.target.value)}
                        aria-label="Powiązanie uruchomienia"
                      />
                    ) : null}
                    <Input
                      placeholder="Tagi, po przecinku"
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      aria-label="Tagi uruchomienia"
                    />
                  </div>
                  <PipelineCostNotice pipeline={pipeline} pipelines={list} runs={runs} />
                </div>
                {run?.status === 'paused' && run.pipelineId === pipeline.id && (
                  <Tooltip content="Kroki zakończone zostają, przerwane i nieudane uruchomią się od nowa.">
                    <Button variant="outline" onPress={() => void resume(run.id)}>
                      <RotateCw /> Wznów
                    </Button>
                  </Tooltip>
                )}
                {run?.status === 'running' ? (
                  <Button variant="danger" onPress={() => void api.pipelineStop(run.id)}>
                    <Square /> Zatrzymaj
                  </Button>
                ) : (
                  <Tooltip content={missing.length ? `Brakuje: ${missing.map((m) => AGENT_NAMES[m]).join(', ')}` : ''}>
                    <Button isDisabled={!goal.trim() || !projectId || missing.length > 0} onPress={() => void start()}>
                      <Play /> Uruchom
                    </Button>
                  </Tooltip>
                )}
                <IconButton
                  label="Resetuj układ"
                  variant="outline"

                  isDisabled={!pipeline.layout}
                  onPress={reset}
                >
                  <RotateCcw />
                </IconButton>
                <IconButton label="Edytuj" variant="outline" onPress={() => setEditing(pipeline)}>
                  <Pencil />
                </IconButton>
                <IconButton
                  label="Duplikuj"
                  variant="outline"

                  onPress={() =>
                    setEditing({
                      ...structuredClone(pipeline),
                      id: `p${Date.now().toString(36)}`,
                      name: forkTitle(pipeline.name, {
                        copy: tr('kopia'),
                        fallback: pipeline.name.trim() ? undefined : tr('Kopia')
                      })
                    })
                  }
                >
                  <Copy />
                </IconButton>
                <IconButton
                  label="Usuń"
                  variant="danger"

                  onPress={() =>
                    void attempt(
                      async () => (
                        discardPendingSave(pending.current, pipeline.id),
                        await api.pipelineRemove(pipeline.id),
                        setList(await api.pipelinesList()),
                        setActive(undefined)
                      )
                    )
                  }
                >
                  <Trash2 />
                </IconButton>
              </div>
              {missing.length > 0 && (
                <div className="small" style={{ padding: '6px 12px', color: 'var(--warn)' }}>
                  Nie wykryto: {missing.map((m) => AGENT_NAMES[m]).join(', ')}. Zmień agenta w kroku albo zainstaluj go
                  (Ustawienia → Agenci).
                </div>
              )}
              <ParallelWriters
                key={pipeline.id}
                steps={pipeline.steps}
                onOrder={(steps) => commit({ ...pipeline, steps })}
              />
              <div className="flow" role="presentation" onKeyDown={onFlowKeyDown}>
                <p id="flow-keys-hint" className="sr-only">
                  Strzałki przesuwają krok o jedną kratkę, Shift ze strzałkami zmienia jego rozmiar, Enter pokazuje
                  szczegóły.
                </p>
                <output className="sr-only" aria-live="polite" data-no-i18n>
                  {note}
                </output>
                <ReactFlow
                  key={pipeline.id}
                  nodes={nodes}
                  edges={edges}
                  nodeTypes={nodeTypes}
                  onNodesChange={onNodesChange}
                  onNodeDragStop={onDragStop}
                  snapToGrid
                  snapGrid={[GRID, GRID]}
                  disableKeyboardA11y
                  edgesFocusable={false}
                  fitView
                  fitViewOptions={{ padding: '8.33%', maxZoom: 1 }}
                  proOptions={{ hideAttribution: true }}
                  ariaLabelConfig={FLOW_LABELS}
                  onNodeClick={(_, n) => setStep(n.id)}
                  nodesConnectable={false}
                  forceColorMode={themeType === 'light' ? 'light' : 'dark'}
                >
                  <Background gap={22} size={1.2} />
                  <Controls showInteractive={false} />
                </ReactFlow>
              </div>
            </>
          ) : (
            <Empty
              icon={<Workflow />}
              title="Wybierz potok"
              text="Kliknij potok na liście po lewej, żeby zobaczyć graf kroków i uruchomić go z celem dla agentów."
            />
          )}
        </div>

        <div className="pane" style={{ borderInlineStart: '1px solid var(--border)', padding: 14 }}>
          {step && pipeline ? (
            <div className="col" style={{ gap: 10 }}>
              {(() => {
                const s = pipeline.steps.find((x) => x.id === step)
                if (!s) return null
                return (
                  <>
                    <div className="row">
                      <AgentAvatar id={s.agent} /> <h3 className="grow">{s.role}</h3>{' '}
                      {stepRun && stepStatusIcon(stepRun.status, stepRun.hold)}
                    </div>
                    {stepRun?.hold && shownRun ? (
                      <LimitHoldBar
                        hold={stepRun.hold}
                        target={{ kind: 'pipeline', id: shownRun.id }}
                        itemName={shownRun.goal || pipeline.name}
                      />
                    ) : null}
                    {shownRun && <SessionWarningBar id={pipelineWorkId(shownRun.id, s.id)} />}
                    <div className="small muted">
                      Etap {s.stage} · {AGENT_NAMES[s.agent]} · {s.allowEdits ? 'może zmieniać pliki' : 'tylko odczyt'}
                    </div>
                    <div className="card flat small">{s.prompt}</div>
                  </>
                )
              })()}
              {stepRun?.output ? (
                <div className="output-box" style={{ maxHeight: 'none' }}>
                  <Markdown text={stepRun.output} />
                </div>
              ) : (
                <p className="muted small">Wynik pojawi się tu po uruchomieniu kroku.</p>
              )}
            </div>
          ) : run ? (
            <div className="col">
              <h3>{run.goal}</h3>
              <div className="small muted">
                {run.status === 'running'
                  ? 'W toku'
                  : run.status === 'done'
                    ? 'Zakończony'
                    : run.status === 'failed'
                      ? 'Błąd'
                      : run.status === 'paused'
                        ? 'Wstrzymany, można wznowić'
                        : 'Zatrzymany'}{' '}
                · {ago(run.startedAt)}
                {run.subject ? ` · ${subjectLabel(run.subject)}` : ''}
                {run.tags?.length ? ` · ${run.tags.join(', ')}` : ''}
              </div>
              <RunUsage run={run} />
              {run.hold ? (
                <LimitHoldBar
                  hold={run.hold}
                  target={{ kind: 'pipeline', id: run.id }}
                  itemName={run.goal || list.find((p) => p.id === run.pipelineId)?.name || run.id}
                />
              ) : null}
              {run.steps.map((s) => {
                const def = pipeline?.steps.find((x) => x.id === s.stepId)
                return (
                  <button
                    type="button"
                    key={s.stepId}
                    className="list-item as-button"
                    onClick={() => setStep(s.stepId)}
                  >
                    {stepStatusIcon(s.status, s.hold)} <span className="grow ellipsis">{def?.role || s.stepId}</span>
                    <SessionWarningMark id={pipelineWorkId(run.id, s.stepId)} />
                    {def && <AgentAvatar id={def.agent} size={16} />}
                  </button>
                )
              })}
              <Button variant="outline" size="sm" onPress={() => void api.revealPath(run.handoffFile)}>
                Pokaż handoff.md
              </Button>
            </div>
          ) : (
            <div className="col muted small" style={{ lineHeight: 1.6 }}>
              <h3 style={{ color: 'var(--fg)' }}>Jak to działa</h3>
              <p>
                Każdy krok to osobny agent uruchomiony bez interfejsu w katalogu projektu. Kroki tego samego etapu
                pracują równolegle, kolejne etapy czekają na poprzednie.
              </p>
              <p>
                Wyniki trafiają do <code>.skribly/runs/…/handoff.md</code> — następny agent czyta tylko to, czego
                potrzebuje, zamiast całej rozmowy. To oszczędza tokeny i pozwala łączyć agentów różnych firm.
              </p>
              <p>Kliknij węzeł, żeby zobaczyć polecenie i wynik kroku.</p>
            </div>
          )}
        </div>
      </div>
      {labelMenu.menu}
      {managing && <LabelManager onClose={() => setManaging(false)} />}
      {editing && <Editor value={editing} onClose={() => setEditing(undefined)} onSave={(p) => void save(p)} />}
    </div>
  )
}
