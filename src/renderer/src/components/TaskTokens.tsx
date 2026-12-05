/*
 * The tokens of a task: its agent sessions with tokens by model, the effort the app started them with and the size of
 * the current conversation, and the advice to start fresh from the state file when the context is large after a long
 * break or the conversation is very long. Cost uses the cost settings of the app. The box loads only when the person
 * opens it, because it reads the agents' session files; nothing is polled.
 */

import { Coins } from 'lucide-react'
import { useState } from 'react'
import type { Task, TaskSessionRow, TaskTokens as Tokens, UsageAgent } from '@shared/types'
import { COST_AGENTS, addCost, emptyCost } from '@shared/cost'
import { Button } from '@skribly/ui/actions'
import { api } from '../lib/api'
import { useCost } from '../lib/cost'
import { ago } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { CostAmount } from './Cost'
import { AgentAvatar } from './ui'

const thousands = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)} tys.` : String(n))

export function TaskTokens({ task }: { task: Task }) {
  const projectId = useApp((s) => s.projectId)
  return projectId ? <TokensBox key={`${projectId}:${task.key}`} task={task} projectId={projectId} /> : null
}

function sessionCost(row: TaskSessionRow, price: ReturnType<typeof useCost>['price']) {
  if (!COST_AGENTS.includes(row.agent as UsageAgent)) return undefined
  return row.models.reduce((sum, m) => addCost(sum, price(m.counts, row.agent as UsageAgent, m.model)), emptyCost())
}

function TokensBox({ task, projectId }: { task: Task; projectId: string }) {
  const tools = useCost('board')
  const [data, setData] = useState<Tokens>()
  const [busy, setBusy] = useState(false)
  const load = () =>
    attempt(async () => {
      setBusy(true)
      try {
        setData(await api.taskTokens(task.key, projectId))
      } finally {
        setBusy(false)
      }
    })
  const fresh = (agent: TaskSessionRow['agent']) =>
    attempt(async () => {
      await api.startQueueAdd([{ kind: 'resume', projectId, key: task.key, agent, mode: 'fresh' }])
      useApp.getState().toast('ok', `Nowa sesja zadania ${task.key} czeka w kolejce startów.`)
    })
  const newest = data?.sessions[0]
  return (
    <div className="col task-tokens" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8 }}>
        <h3 className="grow">Tokeny zadania</h3>
        <Button variant="outline" size="sm" isDisabled={busy} onPress={() => void load()}>
          <Coins /> {data ? 'Odśwież' : 'Pokaż zużycie'}
        </Button>
      </div>
      {data && !data.sessions.length && (
        <span className="tiny muted">
          Brak sesji tego zadania. Sesje łączy się z zadaniem, gdy zaczęto je z zadania, gdy działały w jego worktree,
          na jego gałęzi albo wspominają jego numer w pierwszej linii.
        </span>
      )}
      {data?.advice && newest && (
        <div className="card flat col tokens-advice" style={{ gap: 6 }}>
          <div className="small">
            {data.advice.reason === 'large-after-break'
              ? `Rozmowa ma ${thousands(newest.context ?? 0)} tokenów kontekstu, a ostatnia odpowiedź była ${ago(new Date(newest.endedAt).toISOString())}: cache wygasł, więc wznowienie zapłaci za cały kontekst jeszcze raz. Lepiej zacząć od nowa z pliku stanu.`
              : `Rozmowa jest bardzo długa (${thousands(newest.context ?? 0)} tokenów kontekstu, ${newest.messages ?? 0} odpowiedzi). Lepiej zacząć od nowa z pliku stanu.`}
          </div>
          <div className="row">
            <Button size="sm" onPress={() => void fresh(newest.agent)}>
              Nowa sesja z pliku stanu
            </Button>
          </div>
        </div>
      )}
      {data && data.sessions.length > 0 && (
        <div className="col" style={{ gap: 6 }}>
          {data.sessions.map((s) => {
            const cost = tools.shown ? sessionCost(s, tools.price) : undefined
            return (
              <div key={`${s.agent}:${s.id}`} className="card flat col token-session" style={{ gap: 4 }}>
                <div className="row wrap" style={{ gap: 8 }}>
                  <AgentAvatar id={s.agent} size={16} />
                  <span className="grow ellipsis small">{s.title || s.id}</span>
                  <span className="tiny muted">{ago(new Date(s.endedAt).toISOString())}</span>
                  {cost && (
                    <CostAmount cost={cost} tools={tools} agent={s.agent} models={s.models.map((m) => m.model)} />
                  )}
                </div>
                <div className="tiny muted">
                  {s.models
                    .map(
                      (m) =>
                        `${m.model}: ${thousands(m.counts.input + m.counts.output + m.counts.cacheWrite + m.counts.cacheRead)}`
                    )
                    .join(' · ') || 'brak danych o modelu'}
                  {s.effort ? ` · wysiłek: ${s.effort}` : ''}
                  {s.context ? ` · rozmowa: ${thousands(s.context)} tokenów` : ''}
                </div>
              </div>
            )
          })}
          <span className="tiny muted">
            Razem: {thousands(data.tokens)} tokenów w {data.sessions.length} sesjach.
          </span>
        </div>
      )}
    </div>
  )
}
