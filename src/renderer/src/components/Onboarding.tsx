/*
 * This component presents the first steps for setting up a project in Skribly.
 * It derives progress from projects, trackers, agents, skills, sessions, and shortcuts.
 *
 * First steps on the dashboard: a starter list whose state comes from real data (projects, trackers,
 * detected agents, skills in the project, sessions), not from ticking. It is hidden for good once closed. A
 * step that cannot be read from data (for example a used Ctrl+B prefix) is remembered. Works without
 * localStorage. While no agent is found, its step installs one with a button; when one is found and no agent has been
 * started yet, it offers to sign in. Both open the same terminal window as Settings → Agents.
 */
import {
  Bot,
  Check,
  FolderPlus,
  Keyboard,
  ListTodo,
  PlugZap,
  ShieldCheck,
  PlayCircle,
  Rocket,
  Sparkles,
  X,
  type LucideIcon
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { PREFIX } from '../lib/shortcuts'
import { tr } from '../i18n/current'
import { attempt, useApp } from '../store/app'
import { agentOffers } from '../lib/first-agent'
import { InstallButton } from './Install'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'

const KEY = 'skribly.onboarding'
const DISMISSED = `${KEY}.dismissed`

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) localStorage.removeItem(k)
      else localStorage.setItem(k, v)
    } catch {}
  }
}

export function markOnboarding(step: 'prefix' | 'agent' | 'mcp' | 'privacy'): void {
  store.set(`${KEY}.${step}`, '1')
}

export const resetOnboarding = () => store.set(DISMISSED, null)

interface Step {
  id: string
  icon: LucideIcon
  title: string
  text: string
  done: boolean
  action: string
  run: () => void
  extra?: ReactNode
}

export function Onboarding() {
  const { projects, projectId, agents, terminals, setView, set, refreshProjects, setProject, refreshAgents, toast } =
    useApp()
  const [dismissed, setDismissed] = useState(() => store.get(DISMISSED) === '1')
  const [trackers, setTrackers] = useState<boolean>()
  const [skills, setSkills] = useState<boolean>()
  const [busy, setBusy] = useState('')
  const [, setTick] = useState(0)

  useEffect(() => {
    if (dismissed) return
    void api
      .trackersList()
      .then((l) => setTrackers(l.length > 0))
      .catch(() => setTrackers(false))
  }, [dismissed])
  useEffect(() => {
    if (dismissed || !projectId) return setSkills(false)
    let alive = true
    void api
      .skillsInstalled(projectId)
      .then((s) => alive && setSkills(s.skills.some((x) => Object.values(x.installed).some(Boolean))))
      .catch(() => alive && setSkills(false))
    return () => {
      alive = false
    }
  }, [dismissed, projectId])

  const startedAgent = terminals.some((t) => t.kind !== 'shell') || store.get(`${KEY}.agent`) === '1'
  useEffect(() => {
    if (terminals.some((t) => t.kind !== 'shell')) markOnboarding('agent')
  }, [terminals])

  if (dismissed) return null

  const openSettings = (section: string) => {
    store.set('skribly.settings', section)
    setView('settings')
    window.dispatchEvent(new CustomEvent('skribly:settings-section', { detail: section }))
  }
  const firstAgent = agents.find((a) => a.installed)
  const offers = agentOffers(agents, startedAgent)
  const agentButtons = offers.length > 0 && (
    <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
      {offers.map((a) => (
        <InstallButton
          key={a.id}
          tool={a.tool}
          label={a.login ? tr(`Zaloguj: ${a.name}`) : tr(`Zainstaluj ${a.name}`)}
          primary={false}
          small
        />
      ))}
    </div>
  )

  const steps: Step[] = [
    {
      id: 'project',
      icon: FolderPlus,
      title: 'Dodaj projekt',
      text: 'Katalog z repozytorium — Skribly wykryje gałąź bazową, testy i styl commitów.',
      done: projects.length > 0,
      action: 'Dodaj projekt',
      run: () =>
        void attempt(async () => {
          const p = await api.projectAdd()
          if (p) {
            await refreshProjects()
            setProject(p.id)
          }
        })
    },
    {
      id: 'tracker',
      icon: ListTodo,
      title: 'Połącz tracker zadań',
      text: 'Jira, Redmine, GitHub, GitLab albo Linear — Twoje zadania w jednej liście.',
      done: trackers === true,
      action: 'Połącz',
      run: () => openSettings('trackers')
    },
    {
      id: 'agents',
      icon: Bot,
      title: 'Wykryj agentów',
      text: firstAgent
        ? `Znaleziono: ${agents
            .filter((a) => a.installed)
            .map((a) => a.name)
            .join(', ')}.`
        : 'Claude Code, Codex, Cursor Agent, Gemini… — sprawdzimy, co masz w PATH.',
      done: agents.some((a) => a.installed),
      action: firstAgent ? 'Wykryj ponownie' : 'Wykryj',
      run: () =>
        void attempt(async () => {
          setBusy('agents')
          try {
            await refreshAgents(true)
            const found = useApp.getState().agents.filter((a) => a.installed)
            if (!found.length) {
              toast('info', 'Nie znaleziono agentów — w Ustawieniach → Agenci masz polecenia instalacji.')
              openSettings('agents')
            } else toast('ok', `Wykryto ${found.length} ${found.length === 1 ? 'agenta' : 'agentów'}.`)
          } finally {
            setBusy('')
          }
        }),
      extra: agentButtons
    },
    {
      id: 'skills',
      icon: Sparkles,
      title: 'Zainstaluj skille',
      text: 'Gotowe instrukcje dla agentów z repozytorium agent-skills, dopasowane do projektu.',
      done: skills === true,
      action: 'Otwórz Skille',
      run: () => setView('skills')
    },
    {
      id: 'agent',
      icon: PlayCircle,
      title: 'Uruchom pierwszego agenta',
      text: 'Każdy agent w swoim panelu, z powiadomieniem, gdy skończy albo czeka na Ciebie.',
      done: startedAgent,
      action: 'Uruchom',
      run: () => set({ view: 'agents', pendingAgent: firstAgent?.id || 'shell' })
    },
    {
      id: 'mcp',
      icon: PlugZap,
      title: 'Podłącz agenta przez skribly mcp',
      text: 'Serwer MCP dla Twojego agenta: projekty, zadania i podsumowanie zmian bez kopiowania. Polecenie do wklejenia jest w Ustawieniach.',
      done: store.get(`${KEY}.mcp`) === '1',
      action: 'Pokaż',
      run: () => (markOnboarding('mcp'), setTick((n) => n + 1), openSettings('control'))
    },
    {
      id: 'privacy',
      icon: ShieldCheck,
      title: 'Sprawdź prywatność i przełącznik sieci',
      text: 'Co aplikacja robi sama w sieci i na dysku, oraz jeden przełącznik, który wyłącza jej połączenia.',
      done: store.get(`${KEY}.privacy`) === '1',
      action: 'Pokaż',
      run: () => (markOnboarding('privacy'), setTick((n) => n + 1), openSettings('privacy'))
    },
    {
      id: 'prefix',
      icon: Keyboard,
      title: `Wypróbuj ${PREFIX}`,
      text: `W widoku Agenci naciśnij ${PREFIX}, a potem ? — zobaczysz skróty paneli jak w tmux.`,
      done: store.get(`${KEY}.prefix`) === '1',
      action: 'Pokaż',
      run: () => (setView('agents'), toast('info', `Naciśnij ${PREFIX}, puść, potem ? — pojawi się ściąga skrótów.`))
    }
  ]
  const done = steps.filter((s) => s.done).length
  const dismiss = () => (store.set(DISMISSED, '1'), setDismissed(true))

  return (
    <div className="card onboarding" style={{ marginBottom: 14 }} data-tour="onboarding">
      <div className="card-title">
        <Rocket size={16} />
        <span className="grow">Pierwsze kroki</span>
        <span className={`badge ${done === steps.length ? 'ok' : 'accent'}`}>
          {done} z {steps.length}
        </span>
        <Tooltip content="Animowany przewodnik po aplikacji">
          <Button variant="ghost" size="sm" onPress={() => set({ tourOpen: true })}>
            Przewodnik
          </Button>
        </Tooltip>
        <Tooltip content="Ukryj „Pierwsze kroki” (wrócisz do nich w Ustawieniach → Wygląd i przewodnik)">
          <IconButton label="Ukryj pierwsze kroki" tooltip={false} size="sm" onPress={dismiss}>
            <X />
          </IconButton>
        </Tooltip>
      </div>
      <div className="tour-progress" style={{ margin: '0 0 12px' }}>
        <div style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <div className="onboarding-steps">
        {steps.map((s) => (
          <div key={s.id} className={`onboarding-step ${s.done ? 'done' : ''}`}>
            <span className="check-circle" aria-hidden>
              {s.done ? <Check size={13} /> : <s.icon size={13} />}
            </span>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="title">{s.title}</div>
              <div className="small muted clamp-2">{s.text}</div>
              {s.extra}
            </div>
            <Button
              variant={s.done ? 'ghost' : 'primary'}
              size="sm"
              isDisabled={busy === s.id}
              onPress={s.run}
              aria-label={`${s.action}: ${s.title}`}
            >
              {s.action}
            </Button>
          </div>
        ))}
      </div>
      {done === steps.length && (
        <div className="row small" style={{ marginTop: 10 }}>
          <span className="grow muted">Wszystko gotowe — możesz ukryć tę kartę.</span>
          <Button variant="outline" size="sm" onPress={dismiss}>
            Ukryj
          </Button>
        </div>
      )}
    </div>
  )
}
