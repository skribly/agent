/*
 * The stage buttons of a task: plan, start, implement per plan, review, estimate, comment draft and merge request
 * draft. Each one starts a fresh agent session with a short stage instruction, with the model and effort suggested
 * for the task size in Settings → Agents. Read-only stages are marked; they run in the main folder and never switch
 * branches. Start is the "Start with an agent" button above, whose dialog carries the suggestion for the recorded size.
 */

import { Eye } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AgentId, Task, TaskStageInfo } from '@shared/types'
import { SIZE_LABEL, TASK_STAGES, suggestModel, type StageSuggestion, type TaskStageId } from '@shared/task-stages'
import { Button } from '@skribly/ui/actions'
import { api, on } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { Choice } from './ui'

export const pickText = (s: StageSuggestion): string =>
  s.model || s.effort ? [s.model, s.effort].filter(Boolean).join(' · ') : 'model agenta'

export function useStageInfo(task: Task, projectId?: string): TaskStageInfo | undefined {
  const id = `${projectId || ''}:${task.key}`
  const [got, setGot] = useState<{ id: string; info: TaskStageInfo }>()
  useEffect(() => {
    if (!projectId) return
    let live = true
    const load = () =>
      void api.taskStageInfo(task.key, projectId).then(
        (info) => live && setGot({ id, info }),
        () => live && setGot({ id, info: { started: false, spec: false } })
      )
    load()
    const off = on('term:status', (t) => {
      if (t.taskKey === task.key && ['done', 'idle', 'exited'].includes(t.status)) load()
    })
    return () => {
      live = false
      off()
    }
  }, [id, projectId, task.key])
  return got?.id === id ? got.info : undefined
}

export function TaskStages({ task }: { task: Task }) {
  const { agents, projectId, settings, refreshTerminals, set } = useApp()
  const installed = agents.filter((a) => a.installed)
  const [agent, setAgent] = useState<AgentId>()
  const [busy, setBusy] = useState<TaskStageId>()
  const [released, setReleased] = useState('')
  const info = useStageInfo(task, projectId)
  const chosen = agent || installed.find((a) => a.id === settings?.defaultAgent)?.id || installed[0]?.id
  if (!projectId) return null

  const run = (stage: Exclude<TaskStageId, 'start'>) =>
    attempt(async () => {
      if (!chosen) return
      setBusy(stage)
      try {
        const pick = suggestModel(settings?.stageModels, chosen, stage, info?.size)
        const r = await api.taskStage({
          projectId,
          task,
          agent: chosen,
          stage,
          model: pick.model,
          effort: pick.effort
        })
        await refreshTerminals()
        set({ view: 'agents', focusTerminal: r.terminal.id })
        useApp.getState().toast('ok', `${TASK_STAGES.find((s) => s.id === stage)?.label}: ${task.key} w nowej sesji.`)
      } finally {
        setBusy(undefined)
      }
    })

  return (
    <div className="col task-stages" style={{ gap: 8 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <h3 className="grow">Etapy</h3>
        <span className="badge" title="Agent wpisuje rozmiar w STATE.md podczas analizy">
          Rozmiar: {info?.size ? SIZE_LABEL[info.size] : 'jeszcze nieznany'}
        </span>
        <Choice
          label="Agent etapów"
          value={chosen || undefined}
          disabled={!installed.length}
          onChange={(value: AgentId) => setAgent(value)}
          options={installed.map((a) => ({ value: a.id, label: a.name }))}
        />
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        {TASK_STAGES.filter((s) => s.id !== 'start').map((stage) => {
          const pick = chosen ? suggestModel(settings?.stageModels, chosen, stage.id, info?.size) : undefined
          return (
            <Button
              key={stage.id}
              variant="outline"
              size="sm"
              isDisabled={!chosen || !!busy}
              aria-label={`${stage.label} — ${stage.hint}`}
              onPress={() => stage.id !== 'start' && void run(stage.id)}
            >
              {stage.readOnly && <Eye />}
              <span>{stage.label}</span>
              {pick && <span className="stage-model">{pickText(pick)}</span>}
            </Button>
          )
        })}
      </div>
      {info?.worktree && released !== `${projectId}:${task.key}` && (
        <div className="row wrap" style={{ gap: 8 }}>
          <span className="tiny muted grow">
            To zadanie ma własny worktree. Gdy jest gotowe, zwolnij go: wróci do puli bez gałęzi (gałąź zostaje).
          </span>
          <Button
            variant="outline"
            size="sm"
            onPress={() =>
              void attempt(async () => {
                const r = await api.taskWorktreeRelease(projectId, task.key)
                if (!r.released) throw new Error(r.reason || 'Nie udało się zwolnić worktree.')
                useApp.getState().toast('ok', `Worktree zadania ${task.key} wrócił do puli.`)
                setReleased(`${projectId}:${task.key}`)
              })
            }
          >
            Zwolnij worktree
          </Button>
        </div>
      )}
      <span className="tiny muted">
        Każdy etap to nowa sesja: kontekst jest w TASK.md, SPEC.md i STATE.md. Etapy z okiem tylko czytają, działają w
        głównym folderze i nie przełączają gałęzi. Modele według rozmiaru ustawisz w Ustawieniach → Agenci.
      </span>
    </div>
  )
}
