/*
 * This component lists agent skills, their repository state, and installation actions.
 * The renderer uses it to search, inspect, download, and manage skills for supported agents.
 * With a project open, ProjectSkills shows the same skills as the agent-skills CLI sees them for that project, and
 * ProjectProfile its .skribly/project.json.
 */

import { BookOpenText, Check, Download, ExternalLink, FileText, RefreshCw, Search, Sparkles, Wand2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { AgentId, SkillInfo, SkillsRepoState, SkillTarget } from '@shared/types'
import { AgentAvatar, AGENT_NAMES, Empty, Markdown, Modal, Spinner } from '../components/ui'
import { api } from '../lib/api'
import { ago } from '../lib/format'
import ProjectSkills from '../components/ProjectSkills'
import ProjectProfile from '../components/ProjectProfile'
import { attempt, useApp } from '../store/app'
import { Button } from '@skribly/ui/actions'
import { Checkbox, Input } from '@skribly/ui/forms'
import { Segmented } from '@skribly/ui/navigation'

const TARGETS: Array<{ id: SkillTarget; label: string; where: string }> = [
  { id: 'claude', label: 'Claude Code', where: '.claude/skills/' },
  { id: 'codex', label: 'Codex', where: '.agents/skills/' },
  { id: 'cursor', label: 'Cursor', where: '.agents/skills/' },
  { id: 'gemini', label: 'Gemini CLI', where: '.agents/skills/ + .gemini/commands/' },
  { id: 'opencode', label: 'OpenCode', where: '.agents/skills/ + .opencode/commands/' },
  { id: 'windsurf', label: 'Windsurf', where: '.agents/skills/ + .windsurf/workflows/' },
  { id: 'copilot', label: 'Copilot', where: '.agents/skills/' }
]

const CATEGORY: Record<string, string> = {
  workflow: 'Przepływ pracy',
  trackers: 'Trackery',
  quality: 'Jakość',
  audit: 'Audyty',
  docs: 'Dokumentacja',
  git: 'Git',
  frontend: 'Frontend',
  ops: 'Utrzymanie',
  meta: 'Oszczędzanie tokenów',
  testing: 'Testy',
  performance: 'Wydajność',
  security: 'Bezpieczeństwo',
  devops: 'DevOps'
}

function Install({
  skills,
  projectId,
  onClose,
  onDone
}: {
  skills: SkillInfo[]
  projectId: string
  onClose: () => void
  onDone: () => void
}) {
  const agents = useApp((s) => s.agents)
  const detected = TARGETS.filter((t) => agents.find((a) => a.id === t.id)?.installed).map((t) => t.id)
  const [targets, setTargets] = useState<SkillTarget[]>(detected.length ? detected : ['claude', 'codex', 'cursor'])
  const [log, setLog] = useState<string[]>()
  const [busy, setBusy] = useState(false)
  const supported = new Set(skills.flatMap((s) => s.targets))
  const go = () =>
    attempt(async () => {
      setBusy(true)
      try {
        setLog(await api.skillsInstall({ projectId, skills: skills.map((s) => s.name), targets }))
        onDone()
      } finally {
        setBusy(false)
      }
    })
  return (
    <Modal
      title={skills.length === 1 ? `Zainstaluj: ${skills[0].title}` : `Zainstaluj ${skills.length} skille`}
      onClose={onClose}
      footer={
        log ? (
          <Button onPress={onClose}>Gotowe</Button>
        ) : (
          <>
            <Button variant="outline" onPress={onClose}>
              Anuluj
            </Button>
            <Button isDisabled={!targets.length || busy} onPress={() => void go()}>
              {busy ? <Spinner /> : <Download />} Zainstaluj w projekcie
            </Button>
          </>
        )
      }
    >
      {log ? (
        <div className="output-box">{log.join('\n')}</div>
      ) : (
        <>
          <p className="muted">
            Claude Code czyta .claude/skills, a Codex, Cursor, Gemini, OpenCode, Windsurf i Copilot — jeden wspólny
            folder .agents/skills, więc skill jest zapisany raz. Pliki trafiają do repozytorium projektu, więc zespół ma
            te same skille.
          </p>
          <div className="grid cols-2" style={{ gap: 6 }}>
            {TARGETS.map((t) => (
              <Checkbox
                key={t.id}
                aria-label={t.label}
                className="card flat"
                style={{ padding: '8px 10px', opacity: supported.has(t.id) ? 1 : 0.5 }}
                isDisabled={!supported.has(t.id)}
                isSelected={targets.includes(t.id)}
                onChange={(on) => setTargets(on ? [...targets, t.id] : targets.filter((x) => x !== t.id))}
              >
                <span style={{ display: 'block' }}>
                  {t.label} {detected.includes(t.id) && <span className="badge ok">wykryty</span>}
                </span>
                <code className="tiny muted" style={{ display: 'block' }}>
                  {t.where}
                </code>
              </Checkbox>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}

export default function Skills() {
  const { projectId, projects, agents, settings, refreshTerminals, set } = useApp()
  const project = projects.find((p) => p.id === projectId)
  const [state, setState] = useState<SkillsRepoState>()
  const [syncing, setSyncing] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [open, setOpen] = useState<SkillInfo>()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [installing, setInstalling] = useState<SkillInfo[]>()

  const load = useCallback(
    async () => setState(projectId ? await api.skillsInstalled(projectId) : await api.skillsState()),
    [projectId]
  )
  useEffect(() => {
    void (projectId ? api.skillsInstalled(projectId) : api.skillsState()).then(setState).catch(() => undefined)
  }, [projectId])

  const sync = () =>
    attempt(async () => {
      setSyncing(true)
      try {
        await api.skillsSync()
        await load()
      } finally {
        setSyncing(false)
      }
    }, 'Repozytorium skilli jest aktualne.')

  const agent: AgentId =
    (agents.find((a) => a.installed && a.id === settings?.defaultAgent) || agents.find((a) => a.installed))?.id ||
    'claude'
  const startTerminal = async (fn: () => Promise<{ id: string }>) => {
    const t = await fn()
    await refreshTerminals()
    set({ view: 'agents', focusTerminal: t.id })
  }

  const skills = useMemo(() => state?.skills || [], [state])
  const categories = useMemo(() => [...new Set(skills.map((s) => s.category))], [skills])
  const shown = skills.filter(
    (s) =>
      (category === 'all' || s.category === category) &&
      (!query ||
        `${s.name} ${s.title} ${s.description} ${s.tags.join(' ')}`.toLowerCase().includes(query.toLowerCase()))
  )

  return (
    <div className="view">
      <div className="view-head">
        <div className="titles">
          <h1>Skille</h1>
          <p>
            Skille z repozytorium <code>agent-skills</code> — te same procedury dla Claude Code, Codexa, Cursora, Gemini
            i innych. Agent czyta tylko skill, którego potrzebuje, więc nie traci tokenów na długie instrukcje w każdej
            rozmowie.
          </p>
        </div>
        <div className="toolbar" data-tour="skills-sync">
          <Button variant="outline" onPress={() => void sync()} isDisabled={syncing}>
            {syncing ? <Spinner /> : <RefreshCw />} {state?.present ? 'Synchronizuj' : 'Pobierz repozytorium'}
          </Button>
          <Button
            variant="outline"
            isDisabled={!project}
            onPress={() =>
              void attempt(
                () =>
                  startTerminal(async () => {
                    const { terminal } = await api.docsGenerate({ projectId: projectId ?? '', agent })
                    if (!terminal) throw new Error('Agent nie został uruchomiony.')
                    return terminal
                  }),
                'Szkielet .docs zapisany — agent go uzupełnia.'
              )
            }
          >
            <BookOpenText /> Wygeneruj .docs
          </Button>
          <Button
            isDisabled={!project || !picked.size}
            onPress={() => setInstalling(skills.filter((s) => picked.has(s.name)))}
          >
            <Download /> Zainstaluj zaznaczone {picked.size ? `(${picked.size})` : ''}
          </Button>
        </div>
      </div>

      {state && (
        <div className="row wrap small muted" style={{ marginBottom: 14 }}>
          <span className="badge">{state.url || settings?.skillsRepoUrl}</span>
          {state.commit && (
            <span>
              wersja <code>{state.commit.slice(0, 7)}</code>
            </span>
          )}
          {state.updated && <span>· zsynchronizowano {ago(state.updated)}</span>}
          {state.error && <span style={{ color: 'var(--danger)' }}>· {state.error}</span>}
          {project && (
            <Button
              variant="ghost"
              size="sm"
              isDisabled={!skills.some(countInstalled)}
              onPress={() =>
                void attempt(() =>
                  startTerminal(() =>
                    api.skillsAdapt({
                      projectId: project.id,
                      agent,
                      skills: skills.filter(countInstalled).map((s) => s.name)
                    })
                  )
                )
              }
            >
              <Wand2 /> Dopasuj zainstalowane do projektu ({agentNameShort(agent)})
            </Button>
          )}
        </div>
      )}

      {!state ? (
        <Spinner />
      ) : !state.present ? (
        <Empty
          icon={<Sparkles />}
          title="Pobierz skille"
          text="Skribly sklonuje repozytorium agent-skills do swojego katalogu danych. Adres można zmienić w Ustawieniach (np. na własny fork)."
        >
          <Button onPress={() => void sync()}>{syncing ? <Spinner /> : <Download />} Pobierz</Button>
        </Empty>
      ) : (
        <>
          {project && (
            <ProjectSkills
              key={project.id}
              projectId={project.id}
              agent={agent}
              agentName={agentNameShort(agent)}
              query={query}
              onTerminal={startTerminal}
            />
          )}
          {project && <ProjectProfile key={`profile-${project.id}`} projectId={project.id} />}
          <div className="toolbar" style={{ marginBottom: 14 }}>
            <div className="row" style={{ width: 300 }}>
              <Search size={14} color="var(--muted)" />
              <Input
                className="grow"
                placeholder="Szukaj skilla"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <Segmented
              label="Kategoria"
              size="sm"
              value={category}
              onChange={setCategory}
              options={[
                { value: 'all', label: 'Wszystkie' },
                ...categories.map((c) => ({ value: c, label: CATEGORY[c] || c }))
              ]}
            />
          </div>
          <div className="grid cols-3">
            {shown.map((s) => (
              <div
                key={s.name}
                className="card hover col"
                role="presentation"
                style={{ gap: 8 }}
                onClick={(e) => (e.target as HTMLElement).closest('.skill-pick') || setOpen(s)}
              >
                <div className="row">
                  <Checkbox
                    className="check-bare skill-pick"
                    isSelected={picked.has(s.name)}
                    onChange={(on) =>
                      setPicked((p) => {
                        const n = new Set(p)
                        if (on) n.add(s.name)
                        else n.delete(s.name)
                        return n
                      })
                    }
                    aria-label={`Zaznacz ${s.title}`}
                  >
                    {null}
                  </Checkbox>
                  <strong className="grow ellipsis">{s.title}</strong>
                  {countInstalled(s) > 0 && (
                    <span className="badge ok">
                      <Check /> {countInstalled(s)}
                    </span>
                  )}
                </div>
                <code className="tiny muted">/{s.name}</code>
                <div
                  className="small muted"
                  style={{
                    lineHeight: 1.5,
                    display: '-webkit-box',
                    WebkitLineClamp: 3,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden'
                  }}
                >
                  {s.description}
                </div>
                <div className="row wrap" style={{ gap: 4, marginTop: 'auto' }}>
                  <span className="badge accent">{CATEGORY[s.category] || s.category}</span>
                  {s.targets.slice(0, 5).map((t) =>
                    t === 'windsurf' ? (
                      <span key={t} className="badge">
                        windsurf
                      </span>
                    ) : (
                      <AgentAvatar key={t} id={t as AgentId} size={16} />
                    )
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {open && (
        <Modal
          wide
          title={open.title}
          onClose={() => setOpen(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => void api.revealPath(`${state?.path}/${open.path}`)}>
                <FileText /> Pokaż pliki
              </Button>
              {state?.url && /^https?:/.test(state.url) && (
                <Button
                  variant="outline"
                  onPress={() => void api.openExternal(`${state.url.replace(/\.git$/, '')}/tree/main/${open.path}`)}
                >
                  <ExternalLink /> GitHub
                </Button>
              )}
              <Button isDisabled={!project} onPress={() => (setInstalling([open]), setOpen(undefined))}>
                <Download /> Zainstaluj
              </Button>
            </>
          }
        >
          <div className="row wrap">
            {TARGETS.map((t) => (
              <span key={t.id} className={`badge ${open.installed[t.id] ? 'ok' : ''}`} title={t.where}>
                {open.installed[t.id] && <Check />} {t.label}
              </span>
            ))}
          </div>
          <Markdown text={(open.body || open.description).replace(/^---[\s\S]*?---\n/, '')} />
        </Modal>
      )}
      {installing && projectId && (
        <Install
          skills={installing}
          projectId={projectId}
          onClose={() => setInstalling(undefined)}
          onDone={() => (setPicked(new Set()), void load())}
        />
      )}
    </div>
  )
}

const countInstalled = (s: SkillInfo) => Object.values(s.installed).filter(Boolean).length
const agentNameShort = (id: AgentId) => AGENT_NAMES[id].split(' ')[0]
