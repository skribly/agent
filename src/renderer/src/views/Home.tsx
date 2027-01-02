/*
 * This component displays the project dashboard with recent activity and common actions.
 * The renderer uses it as the initial view for opening projects and starting work.
 */

import { Bot, Clock, FolderGit2, FolderPlus, GitCommitHorizontal, ListTodo, PlayCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CostSummary, DashboardData } from '@shared/types'
import { readsAny } from '@shared/history-consent'
import { activeProjects } from '@shared/project-archive'
import { AgentAvatar, Empty } from '../components/ui'
import { Onboarding } from '../components/Onboarding'
import { TokenChart } from '../components/TokenChart'
import { RecentWorkCard } from '../components/RecentWork'
import { CostStatCard } from '../components/Cost'
import { CardGrid } from '../components/CardGrid'
import { tr } from '../i18n'
import { useCost } from '../lib/cost'
import { ActivityCard, TopReposCard, useActivity } from '../components/ActivityCard'
import { runInstall } from '../components/Install'
import { RemoveProjectButton } from '../components/RemoveProject'
import { api } from '../lib/api'
import { ago, plural } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { Button } from '@skribly/ui/actions'

export function Home() {
  const { agents, projects: all, terminals, setView, set, refreshProjects, setProject } = useApp()
  const projects = activeProjects(all)
  const ready = !agents.length || agents.some((a) => a.installed)
  const [data, setData] = useState<DashboardData>()
  const activity = useActivity()
  const [vcsAccounts, setVcsAccounts] = useState<number>()
  const cost = useCost('dashboard')
  const allowed = useApp((s) => readsAny(s.settings?.historyConsent))
  const [costSummary, setCostSummary] = useState<CostSummary>()
  useEffect(() => {
    if (!cost.shown) return
    void api
      .costSummary()
      .then(setCostSummary)
      .catch(() => undefined)
  }, [cost.shown, cost.cost, data])
  useEffect(() => {
    void api
      .dashboard()
      .then(setData)
      .catch(() => undefined)
  }, [projects.length, terminals.length, activity.data?.updatedAt])
  useEffect(() => {
    void api
      .vcsAccounts()
      .then((l) => setVcsAccounts(l.length))
      .catch(() => undefined)
  }, [])

  const addProject = () =>
    attempt(async () => {
      const p = await api.projectAdd()
      if (p) {
        await refreshProjects()
        setProject(p.id)
      }
    })

  return (
    <div className="view">
      <div className="hero" style={{ marginBottom: 16 }}>
        <h1>{ready ? 'Dzień dobry. Twoi agenci są gotowi.' : 'Dzień dobry. Zacznij od dodania agenta.'}</h1>
        <p>
          Jedno okno na Claude Code, Codexa, Cursora, Gemini i innych: zadania z trackerów, skille, potoki agentów,
          audyty i commit w stylu projektu — bez kopiowania między terminalami.
        </p>
        <div className="row wrap" style={{ marginTop: 14 }}>
          <Button onPress={() => set({ view: 'agents', pendingAgent: agents.find((a) => a.installed)?.id || 'shell' })}>
            <PlayCircle /> Uruchom agenta
          </Button>
          <Button variant="outline" onPress={() => setView('tasks')}>
            <ListTodo /> Moje zadania
          </Button>
          <Button variant="outline" onPress={() => void addProject()}>
            <FolderPlus /> Dodaj projekt
          </Button>
          <span className="grow" />
          <div className="row wrap" style={{ gap: 6 }}>
            {agents.map((a) =>
              a.installed ? (
                <span key={a.id} className="agent-chip" title={`${a.name} ${a.version || ''}`}>
                  <AgentAvatar id={a.id} size={18} /> {a.name}
                </span>
              ) : (
                <button
                  type="button"
                  key={a.id}
                  className="agent-chip off"
                  title={`${a.name} — kliknij, aby zainstalować`}
                  onClick={() => void runInstall(a.id)}
                  style={{ cursor: 'pointer' }}
                >
                  <AgentAvatar id={a.id} size={18} /> {a.name}
                </button>
              )
            )}
          </div>
        </div>
      </div>

      <Onboarding />

      <CardGrid
        label={tr('Statystyki')}
        columns={cost.shown ? 'cols-5' : 'cols-4'}
        tour="home-stats"
        style={{ marginBottom: 14 }}
      >
        <div className="card stat">
          <div className="icon">
            <Bot size={18} />
          </div>
          <div className="value">{data?.runningAgents ?? 0}</div>
          <div className="label">agentów pracuje teraz</div>
        </div>
        <div className="card stat" role="presentation" onClick={() => setView('agents')} style={{ cursor: 'pointer' }}>
          <div
            className="icon"
            style={{ background: 'color-mix(in srgb, var(--warn) 16%, transparent)', color: 'var(--warn)' }}
          >
            <Clock size={18} />
          </div>
          <div className="value">{data?.waitingAgents ?? 0}</div>
          <div className="label">czeka na Twoją decyzję</div>
        </div>
        <div className="card stat" role="presentation" onClick={() => setView('tasks')} style={{ cursor: 'pointer' }}>
          <div className="icon">
            <ListTodo size={18} />
          </div>
          <div className="value">{data?.openTasks ?? 0}</div>
          <div className="label">zadań w toku</div>
        </div>
        <div className="card stat">
          <div className="icon">
            <GitCommitHorizontal size={18} />
          </div>
          <div className="value">{data?.commitsWeek ?? 0}</div>
          <div className="label">Twoich commitów w 7 dni</div>
        </div>
        {cost.shown && <CostStatCard tools={cost} summary={allowed ? costSummary : undefined} />}
      </CardGrid>

      <RecentWorkCard />

      <ActivityCard activity={activity} accounts={vcsAccounts} />

      <div className="grid cols-2" style={{ marginBottom: 14 }}>
        <TokenChart report={data?.usage} />
        <TopReposCard activity={activity} />
      </div>

      <div className="grid cols-2">
        <div className="card">
          <div className="card-title">
            <FolderGit2 size={16} /> <span className="grow">Projekty</span>
            <Button variant="outline" size="sm" onPress={() => void addProject()}>
              <FolderPlus /> Dodaj
            </Button>
          </div>
          {projects.length ? (
            <div className="list">
              {projects.map((p) => (
                <div key={p.id} className="row" style={{ gap: 2 }}>
                  <button
                    type="button"
                    className="list-item as-button"
                    onClick={() => (setProject(p.id), setView('code'))}
                  >
                    <span className="status-dot" style={{ background: p.color }} />
                    <div className="grow">
                      <div>{p.name}</div>
                      <div className="meta ellipsis">{p.path}</div>
                    </div>
                    <span className="badge">
                      {plural(terminals.filter((t) => t.projectId === p.id).length, 'sesja', 'sesje', 'sesji')}
                    </span>
                  </button>
                  <RemoveProjectButton project={p} />
                </div>
              ))}
            </div>
          ) : (
            <Empty
              icon={<FolderPlus />}
              title="Dodaj pierwszy projekt"
              text="Wskaż katalog z repozytorium — Skribly wykryje gałąź bazową, polecenia testów i styl commitów."
            >
              <Button onPress={() => void addProject()}>
                <FolderPlus /> Wybierz katalog…
              </Button>
            </Empty>
          )}
        </div>
        <div className="card">
          <div className="card-title">
            <GitCommitHorizontal size={16} /> <span className="grow">Ostatnie commity</span>
          </div>
          <div className="list">
            {(data?.recent || []).map((c) => (
              <button
                type="button"
                key={c.hash + c.project}
                className="list-item as-button"
                title={c.path}
                onClick={c.projectId ? () => (setProject(c.projectId), setView('code')) : undefined}
                style={c.projectId ? undefined : { cursor: 'default' }}
              >
                <code className="muted">{c.hash}</code>
                <span className="grow ellipsis">{c.subject}</span>
                <span className="meta">
                  {c.project}
                  {c.projectId ? '' : ' (folder)'} · {ago(c.date)}
                </span>
              </button>
            ))}
            {!data?.recent.length && (
              <Empty
                icon={<GitCommitHorizontal />}
                title="Brak commitów z ostatnich 14 dni"
                text={
                  projects.length
                    ? 'Uruchom agenta nad zadaniem albo zapisz zmiany w widoku Kod i git — commity pojawią się tutaj.'
                    : 'Najpierw dodaj projekt z repozytorium git.'
                }
              >
                {projects.length ? (
                  <Button variant="outline" onPress={() => setView('code')}>
                    <GitCommitHorizontal /> Otwórz Kod i git
                  </Button>
                ) : (
                  <Button variant="outline" onPress={() => void addProject()}>
                    <FolderPlus /> Dodaj projekt
                  </Button>
                )}
              </Empty>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
