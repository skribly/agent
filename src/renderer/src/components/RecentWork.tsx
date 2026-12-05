/*
 * The Recent work card on Home: the tasks agents worked on during the last working day that had sessions (weekends are
 * skipped), each with a choice between the last session and a fresh one from the state file, and between a terminal and
 * a chat. Fresh is preselected for a large, old session. "Wznów zaznaczone" sends the terminal choices through the
 * background start queue; chat choices open a chat in the Agents view. The card can be dismissed for that day and is
 * brought back from the command palette. It loads when shown and when the main process says it changed; no polling.
 */

import { History, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AgentId, RecentTask, RecentWork, ResumeWhere } from '@shared/types'
import { resumePrompt } from '@shared/recent-work'
import { Segmented } from '@skribly/ui/navigation'
import { Button, IconButton } from '@skribly/ui/actions'
import { Checkbox } from '@skribly/ui/forms'
import { api, on } from '../lib/api'
import { ago } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { useChats } from '../store/chats'
import { AgentAvatar } from './ui'

type Mode = 'last' | 'fresh'
interface Choice {
  on: boolean
  mode: Mode
  where: ResumeWhere
}

const idOf = (t: RecentTask) => `${t.projectId}:${t.key}`
const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
export const tokenText = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)} tys. tokenów` : `${n} tokenów`)

export function useRecentWork(): RecentWork | undefined {
  const [work, setWork] = useState<RecentWork>()
  useEffect(() => {
    let live = true
    const load = () =>
      void api.recentWork().then(
        (w) => live && setWork(w),
        () => undefined
      )
    load()
    const off = on('recent-work:changed', load)
    return () => {
      live = false
      off()
    }
  }, [])
  return work
}

export function RecentWorkCard() {
  const work = useRecentWork()
  return work?.day && !work.dismissed && work.tasks.length ? <Card work={work} day={work.day} /> : null
}

function Card({ work, day }: { work: RecentWork; day: string }) {
  const { agents, projects, settings, set } = useApp()
  const [edits, setEdits] = useState<Record<string, Partial<Choice>>>({})
  const [busy, setBusy] = useState(false)
  const choice = (t: RecentTask): Choice => ({
    on: true,
    mode: t.last?.canResume ? t.advice : 'fresh',
    where: t.where,
    ...edits[idOf(t)]
  })
  const edit = (t: RecentTask, patch: Partial<Choice>) =>
    setEdits((all) => ({ ...all, [idOf(t)]: { ...all[idOf(t)], ...patch } }))
  const chosen = work.tasks.filter((t) => choice(t).on)
  const agentFor = (t: RecentTask): AgentId =>
    t.last?.agent ||
    agents.find((a) => a.installed && a.id === settings?.defaultAgent)?.id ||
    agents.find((a) => a.installed)?.id ||
    'claude'

  const resume = () =>
    attempt(async () => {
      setBusy(true)
      try {
        const queued = chosen.filter((t) => choice(t).where === 'terminal')
        const chats = chosen.filter((t) => choice(t).where === 'chat')
        await Promise.all(
          chosen.map((t) => api.recentWorkWhere({ projectId: t.projectId, key: t.key, where: choice(t).where }))
        )
        if (queued.length)
          await api.startQueueAdd(
            queued.map((t) => {
              const mode = choice(t).mode
              return {
                kind: 'resume' as const,
                projectId: t.projectId,
                key: t.key,
                agent: agentFor(t),
                mode,
                sessionId: mode === 'last' ? t.last?.id : undefined
              }
            })
          )
        for (const t of chats) {
          const project = projects.find((p) => p.id === t.projectId)
          if (!project) continue
          const mode = choice(t).mode
          const id = useChats.getState().open({
            agent: agentFor(t),
            cwd: project.path,
            projectId: project.id,
            title: `${t.key} · chat`,
            allowEdits: false,
            ...(mode === 'last' && t.last ? { sessionId: t.last.id } : {})
          })
          void useChats
            .getState()
            .send(
              id,
              mode === 'last'
                ? `Wznawiamy zadanie ${t.key}. Przeczytaj ${t.rel}/STATE.md, powiedz w dwóch zdaniach, na czym stanęliśmy, i zaproponuj następny krok.`
                : resumePrompt(t.key, t.rel)
            )
        }
        useApp.getState().toast('ok', `Wznawiam ${chosen.length} zadań: sesje pojawią się w widoku Agenci.`)
        set({ view: 'agents' })
      } finally {
        setBusy(false)
      }
    })

  return (
    <div className="card col recent-work" style={{ gap: 8, marginBottom: 14 }}>
      <div className="card-title">
        <History size={16} /> <span className="grow">Ostatnia praca: {dayLabel(day)}</span>
        <IconButton label="Ukryj kartę" size="sm" onPress={() => void api.recentWorkDismiss(day)}>
          <X />
        </IconButton>
      </div>
      {work.tasks.map((t) => {
        const c = choice(t)
        const canLast = Boolean(t.last?.canResume)
        return (
          <div key={idOf(t)} className="row wrap recent-task" style={{ gap: 10 }}>
            <Checkbox isSelected={c.on} onChange={(v) => edit(t, { on: v })}>
              <span className="sr-only">Zaznacz {t.key}</span>
            </Checkbox>
            <div className="grow" style={{ minWidth: 200 }}>
              <div className="ellipsis">
                <code className="muted">{t.key}</code> {t.title}
              </div>
              <div className="meta ellipsis row" style={{ gap: 6 }}>
                {t.last && <AgentAvatar id={t.last.agent} size={14} />}
                {t.projectName} · {t.last ? ago(new Date(t.last.endedAt).toISOString()) : ''}
                {t.last && t.last.tokens > 0 ? ` · ${tokenText(t.last.tokens)}` : ''}
                {t.sessions > 1 ? ` · ${t.sessions} sesje` : ''}
              </div>
            </div>
            <Segmented
              label={`Sesja dla ${t.key}`}
              size="sm"
              value={c.mode}
              onChange={(v) => edit(t, { mode: v })}
              options={[
                { value: 'last', label: 'Ostatnia sesja', isDisabled: !canLast },
                { value: 'fresh', label: 'Nowa z pliku stanu' }
              ]}
            />
            <Segmented
              label={`Gdzie dla ${t.key}`}
              size="sm"
              value={c.where}
              onChange={(v) => edit(t, { where: v })}
              options={[
                { value: 'terminal', label: 'Terminal' },
                { value: 'chat', label: 'Czat' }
              ]}
            />
          </div>
        )
      })}
      <div className="row" style={{ gap: 8 }}>
        <Button isDisabled={!chosen.length || busy} onPress={() => void resume()}>
          Wznów zaznaczone ({chosen.length})
        </Button>
        <span className="tiny muted grow">
          Nowa sesja czyta TASK.md i STATE.md zamiast starej rozmowy; to tańsze, gdy ostatnia jest duża i dawna.
        </span>
      </div>
    </div>
  )
}
