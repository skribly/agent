/*
 * Settings → Projekty: the list of active and archived projects and the tabbed ProjectEditor for one project. Draft
 * state lives above the tabs so edits survive switching tabs and saving writes every tab's fields.
 */
import { FolderGit2, FolderOpen, FolderPlus, Link2, Pencil, Save, Trash2, Wand2 } from 'lucide-react'
import { useEffect, useState, type ChangeEvent } from 'react'
import { activeProjects } from '@shared/project-archive'
import { repoNameFromPath, type ProjectRepo } from '@shared/project-repos'
import { normalizeExperimental, wslSettingShown } from '@shared/settings-experimental'
import type { Project, ProjectConfig, TrackerAccount, TrackerProject } from '@shared/types'
import type { WorkRecordMode } from '@shared/work-record'
import { Button } from '@skribly/ui/actions'
import { Input, Select } from '@skribly/ui/forms'
import { Tooltip } from '@skribly/ui/overlays'
import { tr } from '../i18n/current'
import { api, platform } from '../lib/api'
import { attempt, useApp } from '../store/app'
import { PermissionModeSelect } from './PermissionModePicker'
import { ArchivedProjects, ArchiveProjectButton } from './ProjectArchive'
import { askRemoveProject } from './RemoveProject'
import { Head } from './settings-rows'
import { SettingsTabs } from './SettingsTabs'
import { Empty, Spinner, Switch } from './ui'
import { ProjectAutomationSettings, ProjectWorktreeSettings, ProjectWslSettings } from './WorktreePool'

function withRepoField(repos: ProjectRepo[], index: number, field: 'name' | 'path', value: string): ProjectRepo[] {
  return repos.map((repo, at) => (at === index ? Object.assign({}, repo, { [field]: value }) : repo))
}

function withoutRepo(repos: ProjectRepo[], index: number): ProjectRepo[] {
  return repos.filter((_repo, at) => at !== index)
}

function TrackerSessionReporting({ projectId }: { projectId: string }) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let live = true
    void api.trackerSessionReportingGet(projectId).then((value) => {
      if (live) setOn(value)
      return value
    })
    return () => {
      live = false
    }
  }, [projectId])
  return (
    <div className="setting" id="setting-trackerSessionReporting">
      <div className="grow">
        <div>Raportuj sesje agenta do Skribly Trackera</div>
        <div className="meta">
          Wyłączone domyślnie. Gdy włączone, zmiany stanu paneli agenta uruchomionych dla zadania i przekazanie z
          STATE.md trafiają do sesji agenta w zadaniu Skribly Trackera.
        </div>
        <div className="meta">Do zadania trafią też linki do wypchniętej gałęzi, jej commitów i pull requesta.</div>
      </div>
      <Switch
        on={on}
        label="Raportuj sesje agenta do Skribly Trackera"
        onChange={(value) => {
          setOn(value)
          void attempt(() => api.trackerSessionReportingSet(projectId, value))
        }}
      />
      {on ? <TrackerMessages projectId={projectId} /> : null}
      {on ? <TrackerWorkRecord projectId={projectId} /> : null}
    </div>
  )
}

function TrackerMessages({ projectId }: { projectId: string }) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    let live = true
    void api.trackerMessagesGet(projectId).then((value) => {
      if (live) setOn(value)
      return value
    })
    return () => {
      live = false
    }
  }, [projectId])
  return (
    <div className="setting-extra" id="setting-trackerMessages">
      <div className="row">
        <div className="grow">Przyjmuj wiadomości ze strony zadania</div>
        <Switch
          on={on}
          label="Przyjmuj wiadomości ze strony zadania"
          onChange={(value) => {
            setOn(value)
            void attempt(async () => setOn(await api.trackerMessagesSet(projectId, value)))
          }}
        />
      </div>
      <div className="meta">
        Osobny wybór, wyłączony domyślnie. Gdy ktoś odpisze agentowi w Trackerze na stronie zadania, wiadomość pojawi
        się pod panelem z podpisem autora. Aplikacja pyta Trackera o nowe wiadomości co 20 s, a co 60 s, gdy jej okno
        jest ukryte.
      </div>
      <div className="meta">
        Każda wiadomość czeka na Twoje „Przekaż teraz”, przy każdym agencie i w każdym trybie. Dopiero po kliknięciu
        agent dostaje ją w pliku MESSAGES.md. Nic nie trafia do niego samo.
      </div>
    </div>
  )
}

function TrackerWorkRecord({ projectId }: { projectId: string }) {
  const [mode, setMode] = useState<WorkRecordMode>('off')
  useEffect(() => {
    let live = true
    void api.trackerWorkRecordGet(projectId).then((value) => {
      if (live) setMode(value)
      return value
    })
    return () => {
      live = false
    }
  }, [projectId])
  return (
    <div className="setting-extra">
      <Select
        label="Zapis pracy agenta w Trackerze"
        items={[
          { id: 'off', label: 'Nie wysyłaj' },
          { id: 'api', label: 'Wysyłaj, płacę za API' },
          { id: 'subscription', label: 'Wysyłaj, mam abonament' }
        ]}
        selectedKey={mode}
        onSelectionChange={(k) => {
          const next = String(k) as WorkRecordMode
          setMode(next)
          void attempt(() => api.trackerWorkRecordSet(projectId, next))
        }}
      />
      <div className="meta">
        Osobny wybór, wyłączony domyślnie. Po każdej skończonej turze Tracker dostaje liczbę tokenów z plików agenta, a
        do tego skrót AGENTS.md i pytania agenta, na które odpowiadasz przyciskami aplikacji. Z pytania i jego polecenia
        trafiają tam tylko zwykłe słowa oraz nazwy znanych programów, podpoleceń i opcji, a wartości, ścieżki i adresy
        są ukryte. Koszt trafia tam tylko przy płatnym API, według cennika aplikacji.
      </div>
    </div>
  )
}

function ProjectEditor({ project, onRemove }: { project: Project; onRemove: () => void }) {
  const refreshProjects = useApp((s) => s.refreshProjects)
  const experimental = normalizeExperimental(useApp((s) => s.settings)?.experimental)
  const [name, setName] = useState(project.name)
  const [color, setColor] = useState(project.color)
  const [config, setConfig] = useState<ProjectConfig>(project.config)
  const [checks, setChecks] = useState((project.config.checks || []).join(', '))
  const [busy, setBusy] = useState<'detect' | 'save'>()
  const [trackers, setTrackers] = useState<TrackerAccount[]>([])
  const [loadedPlaces, setLoadedPlaces] = useState<{ trackerId: string; list: TrackerProject[] }>()
  const wslShown = platform === 'win32' && wslSettingShown(experimental, config.wsl)

  const patch = (p: Partial<ProjectConfig>) => setConfig((c) => ({ ...c, ...p }))

  useEffect(() => {
    void api.trackersList().then(setTrackers, () => undefined)
  }, [])
  useEffect(() => {
    const trackerId = config.trackerId
    if (!trackerId) return
    let live = true
    void api.trackerProjects(trackerId, project.id).then(
      (list) => live && setLoadedPlaces({ trackerId, list }),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [config.trackerId, project.id])
  const places = loadedPlaces && loadedPlaces.trackerId === config.trackerId ? loadedPlaces.list : []

  const text = (key: 'baseBranch' | 'branchTemplate' | 'commitTemplate' | 'devUrl') => ({
    value: config[key] || '',
    onChange: (e: ChangeEvent<HTMLInputElement>) => patch({ [key]: e.target.value })
  })

  const detect = () =>
    attempt(async () => {
      setBusy('detect')
      try {
        const found = await api.projectDetectConfig(project.id)
        setConfig((c) => ({ ...c, ...found }))
        if (found.checks) setChecks(found.checks.join(', '))
      } finally {
        setBusy(undefined)
      }
    }, 'Wykryto konwencje repozytorium — sprawdź je i zapisz.')

  const save = () =>
    attempt(async () => {
      setBusy('save')
      try {
        await api.projectUpdate(project.id, {
          name: name.trim() || project.name,
          color,
          config: {
            ...config,
            checks: checks
              .split(',')
              .map((c) => c.trim())
              .filter(Boolean)
          }
        })
        await refreshProjects()
      } finally {
        setBusy(undefined)
      }
    }, 'Zapisano ustawienia projektu.')

  return (
    <div className="col" style={{ gap: 12, paddingTop: 12, borderTop: '1px solid var(--border)', marginTop: 12 }}>
      <SettingsTabs
        section="projects"
        scope={project.id}
        label={`${tr('Projekty')}: ${project.name}`}
        panels={{
          general: (
            <div className="col" style={{ gap: 12 }}>
              <div className="grid cols-2" style={{ gap: 10 }}>
                <div className="field">
                  <span>Nazwa i kolor</span>
                  <div className="row" style={{ gap: 6 }}>
                    <input
                      type="color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      aria-label="Kolor projektu"
                      title="Kolor projektu"
                      style={{
                        width: 34,
                        height: 30,
                        padding: 2,
                        border: '1px solid var(--border)',
                        borderRadius: 7,
                        background: 'var(--input)',
                        cursor: 'pointer',
                        flex: 'none'
                      }}
                    />
                    <Input
                      className="grow"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-label="Nazwa projektu"
                    />
                  </div>
                </div>
                <label className="field">
                  <span>Adres aplikacji w trybie dev</span>
                  <Input
                    style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
                    placeholder="http://localhost:5173"
                    {...text('devUrl')}
                  />
                </label>
              </div>
              <label className="field">
                <span>Sprawdzenia (po przecinku)</span>
                <Input
                  style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
                  placeholder="npm run lint, npm run typecheck, npm test"
                  value={checks}
                  onChange={(e) => setChecks(e.target.value)}
                />
              </label>
              <div className="field">
                <span>Repozytoria projektu</span>
                <p className="muted small">
                  Projekt może obejmować kilka repozytoriów. Zmiany w widoku kodu są pogrupowane i wybierane z listy.
                </p>
                {(config.repos || []).map((repo) => (
                  <div key={repo.path} className="row" style={{ gap: 6, marginTop: 6 }}>
                    <Input
                      className="grow"
                      value={repo.name}
                      aria-label="Nazwa repozytorium"
                      onChange={(e) =>
                        patch({
                          repos: withRepoField(
                            config.repos || [],
                            (config.repos || []).indexOf(repo),
                            'name',
                            e.target.value
                          )
                        })
                      }
                    />
                    <Input
                      className="grow"
                      value={repo.path}
                      aria-label="Ścieżka repozytorium"
                      onChange={(e) =>
                        patch({
                          repos: withRepoField(
                            config.repos || [],
                            (config.repos || []).indexOf(repo),
                            'path',
                            e.target.value
                          )
                        })
                      }
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() =>
                        patch({ repos: withoutRepo(config.repos || [], (config.repos || []).indexOf(repo)) })
                      }
                    >
                      Usuń
                    </Button>
                  </div>
                ))}
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() =>
                      void attempt(async () => {
                        const folder = await api.pickFolder('Dodaj repozytorium do projektu')
                        if (!folder) return
                        const folderName = repoNameFromPath(folder)
                        patch({ repos: [...(config.repos || []), { name: folderName, path: folder }] })
                      })
                    }
                  >
                    Dodaj repozytorium
                  </Button>
                </div>
              </div>
            </div>
          ),
          git: (
            <div className="col" style={{ gap: 12 }}>
              <div className="grid cols-2" style={{ gap: 10 }}>
                <label className="field">
                  <span>Gałąź bazowa</span>
                  <Input placeholder="main" {...text('baseBranch')} />
                </label>
                <label className="field">
                  <span>Wzór gałęzi</span>
                  <Input
                    style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
                    placeholder="feature/{key}-{slug}"
                    {...text('branchTemplate')}
                  />
                </label>
                <label className="field">
                  <span>Wzór commita</span>
                  <Input
                    style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
                    placeholder="puste = wzór z historii repozytorium"
                    {...text('commitTemplate')}
                  />
                </label>
                <Select
                  label="Język commitów"
                  items={[
                    { id: 'auto', label: 'Automatycznie — jak w historii' },
                    { id: 'pl', label: 'Polski' },
                    { id: 'en', label: 'Angielski' }
                  ]}
                  selectedKey={config.commitLanguage || 'auto'}
                  onSelectionChange={(k) => patch({ commitLanguage: String(k) as ProjectConfig['commitLanguage'] })}
                />
              </div>
              <div className="tiny muted" style={{ lineHeight: 1.6 }}>
                Wzór gałęzi: <code>{'{key}'}</code> — numer zadania, <code>{'{slug}'}</code> — tytuł małymi literami z
                myślnikami. Wzór commita: <code>{'{type}'}</code>, <code>{'{scope}'}</code>, <code>{'{subject}'}</code>,{' '}
                <code>{'{key}'}</code>, np. <code>{'{type}({scope}): {subject}'}</code> albo{' '}
                <code>{'[{key}] {subject}'}</code>. Skribly nigdy nie dodaje stopek Co-Authored-By. Adres dev otwiera
                przeglądarka podglądu i audyty WCAG/SEO.
              </div>
              <ProjectWorktreeSettings projectId={project.id} config={config} patch={patch} />
            </div>
          ),
          tracker: (
            <div className="col" style={{ gap: 12 }}>
              <div className="grid cols-2" style={{ gap: 10 }}>
                <Select
                  label="Tracker projektu"
                  items={[
                    { id: '', label: 'Brak — wszystkie trackery' },
                    ...trackers.map((t) => ({ id: t.id, label: t.name }))
                  ]}
                  selectedKey={config.trackerId || ''}
                  onSelectionChange={(k) => patch({ trackerId: String(k), trackerProject: '' })}
                />
                <label className="field">
                  <span>Projekt / repozytorium / zespół w trackerze</span>
                  <Input
                    style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
                    list={`tracker-places-${project.id}`}
                    disabled={!config.trackerId}
                    placeholder={config.trackerId ? 'np. WEB, org/web, api-odjazdow' : 'najpierw wybierz tracker'}
                    value={config.trackerProject || ''}
                    onChange={(e) => patch({ trackerProject: e.target.value })}
                  />
                  <datalist id={`tracker-places-${project.id}`}>
                    {places.map((p) => (
                      <option key={p.id} value={p.key || p.id}>
                        {p.name}
                      </option>
                    ))}
                  </datalist>
                </label>
              </div>
              {trackers.some((t) => t.id === config.trackerId && t.kind === 'skribly') && (
                <TrackerSessionReporting projectId={project.id} />
              )}
            </div>
          ),
          agents: (
            <div className="col" style={{ gap: 12 }}>
              <div className="grid cols-2" style={{ gap: 10 }}>
                <label className="field" htmlFor="project-permission-mode">
                  <span>Domyślny tryb uprawnień</span>
                  <PermissionModeSelect
                    id="project-permission-mode"
                    value={config.defaultPermissionMode}
                    onChange={(defaultPermissionMode) => patch({ defaultPermissionMode })}
                  />
                </label>
              </div>
              <ProjectAutomationSettings config={config} patch={patch} />
              {wslShown && <ProjectWslSettings config={config} patch={patch} />}
            </div>
          )
        }}
      />
      <div className="row wrap">
        <Tooltip content="Gałąź bazowa, polecenia sprawdzeń i adres dev z repozytorium">
          <Button variant="outline" onPress={() => void detect()} isDisabled={!!busy}>
            {busy === 'detect' ? <Spinner /> : <Wand2 />} Wykryj
          </Button>
        </Tooltip>
        <Button variant="outline" onPress={() => void api.revealPath(project.path)}>
          <FolderOpen /> Pokaż katalog
        </Button>
        <span className="grow" />
        <ArchiveProjectButton project={project} />
        <Button variant="danger" onPress={onRemove}>
          <Trash2 /> Usuń z listy
        </Button>
        <Button onPress={() => void save()} isDisabled={!!busy}>
          {busy === 'save' ? <Spinner /> : <Save />} Zapisz
        </Button>
      </div>
    </div>
  )
}

export function ProjectsSettings() {
  const { projects: all, projectId, refreshProjects, setProject } = useApp()
  const projects = activeProjects(all)
  const [open, setOpen] = useState<string | undefined>(projectId)

  const add = () =>
    attempt(async () => {
      const p = await api.projectAdd()
      if (!p) return
      await refreshProjects()
      setProject(p.id)
      setOpen(p.id)
    })

  return (
    <>
      <Head
        title="Projekty"
        text="Konwencje każdego repozytorium: gałąź bazowa, wzór nazw gałęzi i commitów, język commitów, adres aplikacji i polecenia sprawdzeń, które agenci uruchamiają przed oddaniem pracy."
      >
        <Button variant="outline" onPress={() => useApp.getState().set({ cloneOpen: true })}>
          <Link2 /> Sklonuj z linku
        </Button>
        <Button onPress={() => void add()}>
          <FolderPlus /> Dodaj projekt
        </Button>
      </Head>
      {projects.length ? (
        <div className="col" style={{ gap: 10 }}>
          {projects.map((p) => (
            <div key={p.id} className="card" data-project={p.id}>
              <div
                className="row"
                role="presentation"
                style={{ gap: 10, cursor: 'pointer' }}
                onClick={() => setOpen(open === p.id ? undefined : p.id)}
              >
                <span className="status-dot" style={{ background: p.color, width: 12, height: 12 }} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <strong className="ellipsis">{p.name}</strong>
                    {p.id === projectId && <span className="badge accent">bieżący</span>}
                    {p.config.baseBranch && <span className="badge">{p.config.baseBranch}</span>}
                  </div>
                  <div className="tiny muted ellipsis" style={{ fontFamily: 'var(--mono)' }}>
                    {p.path}
                  </div>
                </div>
                <Button variant="ghost" size="sm" onPress={() => setOpen(open === p.id ? undefined : p.id)}>
                  <Pencil /> {open === p.id ? 'Zwiń' : 'Konfiguruj'}
                </Button>
              </div>
              {open === p.id && (
                <ProjectEditor key={p.id + JSON.stringify(p.config)} project={p} onRemove={() => askRemoveProject(p)} />
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="card">
          <Empty
            icon={<FolderGit2 />}
            title="Brak projektów"
            text="Dodaj katalog z repozytorium — Skribly wykryje gałąź bazową, wzór commitów i polecenia sprawdzeń."
          >
            <Button onPress={() => void add()}>
              <FolderPlus /> Dodaj projekt
            </Button>
          </Empty>
        </div>
      )}
      <ArchivedProjects onRemove={askRemoveProject} />
    </>
  )
}
