/*
 * Tab "Rozszerzenia" of the Plugins and MCP view: the developer's own prompts, rules, skills, MCP servers and shell
 * commands, per agent or per technology. Nothing here runs by itself: a prompt is sent by a click, a command runs
 * after a confirmation that shows the whole command, an MCP entry is written after a confirmation too, and hooks
 * are not part of this version. An addition whose content changed after it was switched on is shown as off and marked
 * as changed, and switching it on again binds the switch to what the person sees now.
 */
import { Download, FolderOpen, Pencil, Play, Plus, Send, Server, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type {
  Addition,
  AdditionInput,
  AdditionItem,
  AdditionCheck,
  AdditionKind,
  AdditionScope,
  AdditionsImportPreview,
  AdditionsState
} from '@shared/additions'
import { ADDITION_KINDS, enabledTokens, scopeKey, sameScope, technologyName } from '@shared/additions'
import type { McpAgent, PluginScope, TerminalInfo } from '@shared/types'
import { api } from '../lib/api'
import { ago, plural } from '../lib/format'
import { tr } from '../i18n/current'
import { attempt, useApp } from '../store/app'
import { mayHandOver } from '../store/hand-over'
import { AGENT_NAMES, AgentAvatar, Choice, Empty, focusOnMount, Modal, RefInput, Spinner, Switch } from './ui'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Checkbox, Input, Select } from '@skribly/ui/forms'

const KIND_LABEL: Record<AdditionKind, string> = {
  prompt: 'Prompty',
  rule: 'Reguły',
  skill: 'Skille',
  mcp: 'Serwery MCP',
  command: 'Polecenia'
}
const KIND_ONE: Record<AdditionKind, string> = {
  prompt: 'Prompt',
  rule: 'Reguła',
  skill: 'Skill',
  mcp: 'Serwer MCP',
  command: 'Polecenie'
}
const KIND_HELP: Record<AdditionKind, string> = {
  prompt: 'Tekst do wysłania jednym kliknięciem do panelu agenta.',
  rule: 'Tekst dopisywany do instrukcji zadania (TASK.md), gdy zaczynasz zadanie z aplikacji.',
  skill: 'Folder z plikiem SKILL.md. Po włączeniu dla projektu kopia trafia do katalogu skilli agenta w projekcie.',
  mcp: 'Wpis serwera MCP zapisywany w konfiguracji agenta po potwierdzeniu. Tokeny tylko jako nazwa zmiennej środowiskowej.',
  command: 'Polecenie powłoki jako tekst. Uruchomisz je kliknięciem po potwierdzeniu, które pokazuje całe polecenie.'
}

const MCP_AGENTS: McpAgent[] = ['claude', 'codex', 'cursor', 'gemini']

export const scopeFromKey = (key: string): AdditionScope => {
  if (key === 'agents' || key === 'projects') return { kind: key }
  const [kind, ...rest] = key.split(':')
  return { kind: kind as 'agent' | 'tech', id: rest.join(':') }
}

export const showsFor = (picked: AdditionScope, item: AdditionScope): boolean =>
  sameScope(picked, item) || item.kind === 'agents' || item.kind === 'projects'

function useScopeLabel(state?: AdditionsState) {
  const agents = useApp((s) => s.agents)
  return useCallback(
    (scope: AdditionScope): string => {
      if (scope.kind === 'agents') return 'Wszyscy agenci'
      if (scope.kind === 'projects') return 'Wszystkie projekty'
      if (scope.kind === 'agent')
        return agents.find((a) => a.id === scope.id)?.name || AGENT_NAMES[scope.id] || scope.id
      return state?.technologies.find((t) => t.id === scope.id)?.name || technologyName(scope.id)
    },
    [agents, state]
  )
}

function ScopeSelect({
  id,
  value,
  onChange,
  state,
  label
}: {
  id?: string
  value: string
  onChange: (key: string) => void
  state?: AdditionsState
  label: string
}) {
  const agents = useApp((s) => s.agents)
  return (
    <Choice
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      options={[
        { value: 'agents', label: 'Wszyscy agenci', description: 'Zakres' },
        { value: 'projects', label: 'Wszystkie projekty', description: 'Zakres' },
        ...agents.map((a) => ({ value: `agent:${a.id}`, label: a.name, description: 'Agent' })),
        ...(state?.technologies ?? []).map((t) => ({
          value: `tech:${t.id}`,
          label: t.name,
          description: 'Technologia w projekcie'
        }))
      ]}
    />
  )
}

function originText(a: Addition): string {
  const detail = a.origin.detail ? ` (${a.origin.detail})` : ''
  if (a.origin.type === 'import') return `zaimportowano z pliku${detail}`
  if (a.origin.type === 'skill-folder') return `z folderu${detail}`
  if (a.origin.type === 'team') return 'dodany przez zespół w repozytorium'
  return 'dodany tutaj'
}

function preview(a: Addition): string {
  if (a.kind === 'mcp' && a.mcp)
    return a.mcp.transport === 'stdio'
      ? [a.mcp.command, ...(a.mcp.args || [])].join(' ')
      : `${a.mcp.transport} ${a.mcp.url}`
  if (a.kind === 'skill') return `${plural(a.skill?.files ?? 0, 'plik', 'pliki', 'plików')}, ${tr('w tym SKILL.md')}`
  return a.text || ''
}

interface Draft {
  id?: string
  kind: AdditionKind
  scopeKey: string
  name: string
  description: string
  text: string
  location: 'user' | 'team'
  skillFolder: string
  transport: 'stdio' | 'http' | 'sse'
  command: string
  args: string
  url: string
  envVars: string
  bearerTokenEnv: string
  enable: boolean
}

const blank = (kind: AdditionKind, scope: string, hasProject: boolean): Draft => ({
  kind,
  scopeKey: scope,
  name: '',
  description: '',
  text: '',
  location: 'user',
  skillFolder: '',
  transport: 'stdio',
  command: '',
  args: '',
  url: '',
  envVars: '',
  bearerTokenEnv: '',
  enable: hasProject
})

const draftOf = (i: AdditionItem): Draft => ({
  id: i.id,
  kind: i.kind,
  scopeKey: scopeKey(i.scope),
  name: i.name,
  description: i.description || '',
  text: i.text || '',
  location: i.location,
  skillFolder: '',
  transport: i.mcp?.transport || 'stdio',
  command: i.mcp?.command || '',
  args: (i.mcp?.args || []).join('\n'),
  url: i.mcp?.url || '',
  envVars: (i.mcp?.envVars || []).join(', '),
  bearerTokenEnv: i.mcp?.bearerTokenEnv || '',
  enable: false
})

const inputOf = (d: Draft): AdditionInput => ({
  id: d.id,
  kind: d.kind,
  scope: scopeFromKey(d.scopeKey),
  name: d.name,
  description: d.description,
  text: d.text,
  location: d.location,
  skillFolder: d.skillFolder || undefined,
  mcp:
    d.kind === 'mcp'
      ? {
          transport: d.transport,
          command: d.command,
          args: d.args
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean),
          url: d.url,
          envVars: d.envVars.split(/[,\s]+/).filter(Boolean),
          bearerTokenEnv: d.bearerTokenEnv.trim() || undefined
        }
      : undefined
})

function Editor({
  draft: start,
  state,
  projectId,
  projectName,
  onClose,
  onSaved
}: {
  draft: Draft
  state?: AdditionsState
  projectId?: string
  projectName?: string
  onClose: () => void
  onSaved: () => void
}) {
  const [d, setD] = useState(start)
  const scopeId = useId()
  const [busy, setBusy] = useState(false)
  const patch = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const editing = Boolean(d.id)
  const teamBlocked = !projectId || !state?.teamWritable
  const pick = async () => {
    const folder = await attempt(() => api.additionPickSkillFolder())
    if (folder) patch({ skillFolder: folder, name: d.name || folder.split(/[\\/]/).findLast(Boolean) || '' })
  }
  const save = () =>
    attempt(
      async () => {
        setBusy(true)
        try {
          await api.additionSave(inputOf(d), { projectId, enable: d.enable && Boolean(projectId) })
          onSaved()
          onClose()
        } finally {
          setBusy(false)
        }
      },
      editing ? 'Zapisano zmiany.' : 'Dodano.'
    )
  const needsText = d.kind === 'prompt' || d.kind === 'rule' || d.kind === 'command'
  const ready =
    d.name.trim() &&
    (!needsText || d.text.trim()) &&
    (d.kind !== 'skill' || editing || d.skillFolder) &&
    (d.kind !== 'mcp' || (d.transport === 'stdio' ? d.command.trim() : d.url.trim()))
  return (
    <Modal
      wide
      title={`${editing ? 'Zmień' : 'Nowy dodatek'}: ${KIND_ONE[d.kind]}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={busy || !ready} onPress={() => void save()}>
            {busy ? <Spinner /> : null} Zapisz
          </Button>
        </>
      }
    >
      <div className="col" style={{ gap: 12 }}>
        <div className="small muted">{KIND_HELP[d.kind]}</div>
        <label className="field">
          <span>Nazwa</span>
          <RefInput
            value={d.name}
            onChange={(e) => patch({ name: e.target.value })}
            ref={focusOnMount}
            placeholder={d.kind === 'mcp' ? 'np. docs-server' : 'np. Przegląd zmian'}
          />
        </label>
        <label className="field">
          <span>Opis (opcjonalnie)</span>
          <Input value={d.description} onChange={(e) => patch({ description: e.target.value })} />
        </label>
        <div className="row wrap" style={{ gap: 12 }}>
          <label className="field grow" htmlFor={scopeId}>
            <span>Dla kogo</span>
            <ScopeSelect
              id={scopeId}
              value={d.scopeKey}
              onChange={(key) => patch({ scopeKey: key })}
              state={state}
              label="Zakres dodatku"
            />
          </label>
          {!editing && (
            <Select
              className="grow"
              label="Gdzie zapisać"
              aria-label="Miejsce zapisu"
              items={[
                { id: 'user', label: 'Moje (folder danych aplikacji)' },
                { id: 'team', label: 'Zespół (.skribly/extensions w repozytorium)', isDisabled: teamBlocked }
              ]}
              selectedKey={d.location}
              onSelectionChange={(k) => patch({ location: String(k) as 'user' | 'team' })}
              description={
                teamBlocked
                  ? projectId
                    ? 'Folder zespołu jest tylko do odczytu.'
                    : 'Wybierz projekt, żeby zapisać dla zespołu.'
                  : undefined
              }
            />
          )}
        </div>
        {needsText && (
          <label className="field">
            <span>{d.kind === 'command' ? 'Polecenie' : 'Treść'}</span>
            <textarea
              className="sk-textarea"
              style={{
                minHeight: d.kind === 'command' ? 90 : 200,
                fontFamily: d.kind === 'command' ? 'var(--mono)' : undefined,
                fontSize: 13
              }}
              value={d.text}
              onChange={(e) => patch({ text: e.target.value })}
              spellCheck={false}
            />
          </label>
        )}
        {d.kind === 'skill' && (
          <div className="row" style={{ gap: 8 }}>
            <Button variant="outline" onPress={() => void pick()}>
              <FolderOpen /> {editing ? 'Podmień folder skilla' : 'Wybierz folder skilla'}
            </Button>
            <span className="small muted ellipsis grow" title={d.skillFolder}>
              {d.skillFolder || (editing ? 'Zostaje bieżąca zawartość.' : 'Folder musi zawierać plik SKILL.md.')}
            </span>
          </div>
        )}
        {d.kind === 'mcp' && (
          <div className="col" style={{ gap: 10 }}>
            <Select
              label="Rodzaj"
              aria-label="Rodzaj serwera MCP"
              items={[
                { id: 'stdio', label: 'stdio (polecenie uruchamiane lokalnie)' },
                { id: 'http', label: 'http (serwer zdalny)' },
                { id: 'sse', label: 'sse (serwer zdalny)' }
              ]}
              selectedKey={d.transport}
              onSelectionChange={(k) => patch({ transport: String(k) as Draft['transport'] })}
            />
            {d.transport === 'stdio' ? (
              <>
                <label className="field">
                  <span>Polecenie</span>
                  <Input value={d.command} onChange={(e) => patch({ command: e.target.value })} placeholder="npx" />
                </label>
                <label className="field">
                  <span>Argumenty (jeden w wierszu)</span>
                  <textarea
                    className="sk-textarea"
                    rows={3}
                    style={{ fontFamily: 'var(--mono)' }}
                    value={d.args}
                    onChange={(e) => patch({ args: e.target.value })}
                    spellCheck={false}
                  />
                </label>
                <label className="field">
                  <span>Zmienne środowiskowe, które serwer czyta (same nazwy)</span>
                  <Input
                    value={d.envVars}
                    onChange={(e) => patch({ envVars: e.target.value })}
                    placeholder="DOCS_TOKEN, API_URL"
                  />
                </label>
              </>
            ) : (
              <>
                <label className="field">
                  <span>Adres</span>
                  <Input value={d.url} onChange={(e) => patch({ url: e.target.value })} placeholder="https://" />
                </label>
                <label className="field">
                  <span>Zmienna środowiskowa z tokenem Bearer (sama nazwa)</span>
                  <Input
                    value={d.bearerTokenEnv}
                    onChange={(e) => patch({ bearerTokenEnv: e.target.value })}
                    placeholder="DOCS_TOKEN"
                  />
                </label>
              </>
            )}
            <div className="tiny muted">
              Wartości tokenów nie są nigdzie zapisywane. Plik z tokenem zostanie odrzucony.
            </div>
          </div>
        )}
        {!editing && projectId && (
          <Checkbox isSelected={d.enable} onChange={(on) => patch({ enable: on })}>
            <span className="small">Włącz od razu dla projektu {projectName}</span>
          </Checkbox>
        )}
      </div>
    </Modal>
  )
}

function CommandConfirm({
  item,
  projectName,
  projectId,
  onClose
}: {
  item: AdditionItem
  projectName?: string
  projectId: string
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const run = () =>
    attempt(async () => {
      setBusy(true)
      try {
        const t: TerminalInfo = await api.additionCommandRun({ id: item.id, projectId, command: item.text || '' })
        useApp.getState().set({ view: 'agents', focusTerminal: t.id })
        onClose()
      } finally {
        setBusy(false)
      }
    })
  return (
    <Modal
      title="Uruchomić to polecenie?"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={busy} onPress={() => void run()}>
            {busy ? <Spinner /> : <Play />} Uruchom w terminalu
          </Button>
        </>
      }
    >
      <div className="col" style={{ gap: 10 }}>
        <div className="small">
          Polecenie „{item.name}” uruchomi się w nowym terminalu w katalogu projektu {projectName}. To pełny tekst,
          który zostanie wpisany:
        </div>
        <pre
          className="card flat"
          style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontFamily: 'var(--mono)', fontSize: 13, margin: 0 }}
        >
          {item.text}
        </pre>
        <div className="tiny muted">
          Źródło: {item.location === 'team' ? 'repozytorium (zespół)' : 'Twoje dodatki'}, {originText(item)}.
        </div>
      </div>
    </Modal>
  )
}

function McpApply({
  item,
  projectId,
  projectName,
  onClose
}: {
  item: AdditionItem
  projectId?: string
  projectName?: string
  onClose: () => void
}) {
  const initial: McpAgent[] =
    item.scope.kind === 'agent' && MCP_AGENTS.includes(item.scope.id as McpAgent) ? [item.scope.id as McpAgent] : []
  const [agents, setAgents] = useState<McpAgent[]>(initial)
  const [scope, setScope] = useState<PluginScope>(projectId ? 'project' : 'user')
  const [busy, setBusy] = useState(false)
  const m = item.mcp
  if (!m) return null
  const toggle = (a: McpAgent) => setAgents((list) => (list.includes(a) ? list.filter((x) => x !== a) : [...list, a]))
  const apply = () =>
    attempt(async () => {
      setBusy(true)
      try {
        const done = await api.additionMcpApply({
          id: item.id,
          projectId,
          agents,
          scope,
          shown: { transport: m.transport, command: m.command, args: m.args, url: m.url }
        })
        useApp
          .getState()
          .toast('ok', done.length ? `Zapisano serwer ${item.name}: ${done.join(', ')}` : 'Nic nie zapisano.')
        onClose()
      } finally {
        setBusy(false)
      }
    })
  return (
    <Modal
      title={`Zapisać serwer ${item.name} w konfiguracji agenta?`}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={busy || !agents.length || (scope !== 'user' && !projectId)} onPress={() => void apply()}>
            {busy ? <Spinner /> : <Server />} Zapisz wpis
          </Button>
        </>
      }
    >
      <div className="col" style={{ gap: 12 }}>
        <pre
          className="card flat"
          style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontFamily: 'var(--mono)', fontSize: 13, margin: 0 }}
        >
          {preview(item)}
          {m.envVars?.length ? `\nzmienne: ${m.envVars.map((v) => '${' + v + '}').join(', ')}` : ''}
          {m.bearerTokenEnv ? `\nAuthorization: Bearer ${'${' + m.bearerTokenEnv + '}'}` : ''}
        </pre>
        <div className="field">
          <span>Agenci</span>
          <div className="row wrap" style={{ gap: 12 }}>
            {MCP_AGENTS.map((a) => (
              <Checkbox key={a} isSelected={agents.includes(a)} onChange={() => toggle(a)}>
                <span className="row" style={{ gap: 6 }}>
                  <AgentAvatar id={a} size={14} /> <span className="small">{AGENT_NAMES[a] || a}</span>
                </span>
              </Checkbox>
            ))}
          </div>
        </div>
        <div className="field">
          <span>Zakres zapisu</span>
          <div className="row wrap" style={{ gap: 12 }}>
            <label className="row" style={{ gap: 6 }}>
              <input
                type="radio"
                name="mcp-scope"
                checked={scope === 'project'}
                disabled={!projectId}
                onChange={() => setScope('project')}
              />
              <span className="small">Tylko projekt {projectName || '(wybierz projekt)'}</span>
            </label>
            <label className="row" style={{ gap: 6 }}>
              <input type="radio" name="mcp-scope" checked={scope === 'user'} onChange={() => setScope('user')} />
              <span className="small">Wszędzie (konfiguracja użytkownika)</span>
            </label>
          </div>
        </div>
        <ul className="tiny muted" style={{ margin: 0, paddingInlineStart: 18 }}>
          <li>Wpis nie ma automatycznego zatwierdzania narzędzi: agent pyta tak jak zawsze.</li>
          <li>Tokeny są przekazywane jako odwołania do zmiennych środowiskowych, bez wartości.</li>
          <li>Codex czyta tylko konfigurację użytkownika, więc dla niego wpis idzie tam zawsze.</li>
        </ul>
      </div>
    </Modal>
  )
}

function ImportConfirm({
  preview: p,
  projectId,
  onClose,
  onDone
}: {
  preview: AdditionsImportPreview
  projectId?: string
  onClose: () => void
  onDone: () => void
}) {
  const label = useScopeLabel()
  const [busy, setBusy] = useState(false)
  const fresh = p.items.filter((i) => !i.exists).length
  const apply = () =>
    attempt(async () => {
      setBusy(true)
      try {
        const n = await api.additionsImportApply({ file: p.file, projectId })
        useApp.getState().toast('ok', `Dodano dodatków: ${n}. Są wyłączone, dopóki ich nie włączysz.`)
        onDone()
        onClose()
      } finally {
        setBusy(false)
      }
    })
  return (
    <Modal
      title="Import dodatków"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={busy || !fresh} onPress={() => void apply()}>
            {busy ? <Spinner /> : <Upload />} Dodaj ({fresh})
          </Button>
        </>
      }
    >
      <div className="col" style={{ gap: 10 }}>
        <div className="small">
          Plik <code>{p.file.split(/[\\/]/).pop()}</code> zawiera te dodatki. Nic nie zostało jeszcze dodane.
        </div>
        <div className="card" style={{ padding: 0 }}>
          {p.items.map((i) => (
            <div key={`${i.kind}:${i.name}:${scopeKey(i.scope)}`} className="plugin-row">
              <div className="grow">
                <strong>{i.name}</strong> <span className="badge">{KIND_ONE[i.kind]}</span>{' '}
                <span className="badge">{label(i.scope)}</span>
              </div>
              {i.exists && <span className="tiny muted">już istnieje, zostanie pominięty</span>}
            </div>
          ))}
        </div>
        <div className="tiny muted">
          Trafią do Twoich dodatków i będą wyłączone. Plik z sekretem zostałby odrzucony w całości.
        </div>
      </div>
    </Modal>
  )
}

export function AdditionsPanel({ projectId }: { projectId?: string }) {
  const projects = useApp((s) => s.projects)
  const terminals = useApp((s) => s.terminals)
  const [state, setState] = useState<AdditionsState>()
  const [loading, setLoading] = useState(false)
  const [scope, setScope] = useState('agents')
  const [target, setTarget] = useState('')
  const [editor, setEditor] = useState<Draft>()
  const [confirm, setConfirm] = useState<{ kind: 'command' | 'mcp' | 'remove'; item: AdditionItem }>()
  const [importing, setImporting] = useState<AdditionsImportPreview>()
  const [checked, setChecked] = useState<{ item: AdditionItem; result: AdditionCheck }>()
  const listScopeId = useId()
  const projectName = projects.find((p) => p.id === projectId)?.name
  const label = useScopeLabel(state)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setState(await api.additionsList(projectId))
    } catch (e) {
      useApp.getState().toast('error', (e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [projectId])
  useEffect(() => {
    void load()
  }, [load])

  const picked = useMemo(() => scopeFromKey(scope), [scope])
  const shown = useMemo(() => (state?.items || []).filter((i) => showsFor(picked, i.scope)), [state, picked])
  const panes = useMemo(
    () =>
      terminals.filter(
        (t) =>
          t.status !== 'exited' &&
          !t.hidden &&
          t.kind !== 'shell' &&
          (!projectId || !t.projectId || t.projectId === projectId) &&
          (picked.kind !== 'agent' || t.kind === picked.id)
      ),
    [terminals, projectId, picked]
  )
  const pane = panes.find((t) => t.id === target) || panes[0]

  const send = async (item: AdditionItem) => {
    const text = item.text
    if (!pane || !text || !(await mayHandOver(text))) return
    void attempt(() => api.termSend(pane.id, text), `Wysłano do panelu ${pane.title}.`)
  }
  const runCheck = (item: AdditionItem) =>
    void attempt(async () => setChecked({ item, result: await api.additionCheck(item.id, projectId) }))
  const enable = (item: AdditionItem, on: boolean) => {
    if (!projectId) return
    void attempt(async () => {
      await api.additionEnable({ id: item.id, projectId, enabled: on, hash: on ? item.contentHash : undefined })
      await load()
    })
  }
  const exportOne = (ids?: string[]) =>
    void attempt(async () => {
      const file = await api.additionsExport({ ids, projectId })
      if (file) useApp.getState().toast('ok', `Zapisano paczkę: ${file}`)
    })
  const importPick = () =>
    void attempt(async () => {
      const p = await api.additionsImportPick(projectId)
      if (p) setImporting(p)
    })

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card flat small" style={{ lineHeight: 1.55 }}>
        Własne prompty, reguły, skille, serwery MCP i polecenia dla wybranego agenta albo technologii. To zwykłe pliki:
        Twoje leżą w folderze danych aplikacji, a dodatki zespołu w <code>.skribly/extensions/</code> repozytorium. Nic
        z tego nie uruchamia się samo, a wszystko jest wyłączone, dopóki nie włączysz tego dla projektu. Haki nie są
        częścią tej wersji.
      </div>
      {!projectId && (
        <div className="small" style={{ color: 'var(--warn)' }}>
          Wybierz projekt na górnym pasku: przełączniki, technologie i dodatki zespołu dotyczą projektu.
        </div>
      )}

      <div className="toolbar">
        <label className="row" style={{ gap: 8 }} htmlFor={listScopeId}>
          <span className="small muted">Pokaż dla:</span>
          <ScopeSelect id={listScopeId} value={scope} onChange={setScope} state={state} label="Zakres listy" />
        </label>
        <span className="grow" />
        <Button variant="outline" size="sm" onPress={importPick}>
          <Upload /> Import
        </Button>
        <Button variant="outline" size="sm" isDisabled={!state?.items.length} onPress={() => exportOne()}>
          <Download /> Eksport
        </Button>
      </div>

      <div className="row wrap" style={{ gap: 6 }}>
        <span className="small muted">Dodaj:</span>
        {ADDITION_KINDS.map((k) => (
          <Button key={k} variant="outline" size="sm" onPress={() => setEditor(blank(k, scope, Boolean(projectId)))}>
            <Plus /> {KIND_ONE[k]}
          </Button>
        ))}
      </div>

      {state && (
        <div className="col" style={{ gap: 4 }}>
          {!!projectId && (
            <div className="tiny muted">
              {`Włączone dodatki dodają do każdego zadania około ${enabledTokens(state.items)} tokenów (szacunek: znaki podzielone przez cztery, tylko reguły i skille, bo prompt wysyłasz, kiedy chcesz).`}
            </div>
          )}
          {!!state.technologies.length && (
            <div className="tiny muted">
              Technologie wykryte w projekcie:{' '}
              <span translate="no">
                {state.technologies.map((t) => (t.evidence ? `${t.name} (${t.evidence})` : t.name)).join(', ')}
              </span>
              .
            </div>
          )}
          {!!state.ignored && (
            <div className="small" style={{ color: 'var(--warn)' }}>
              {`Pominięto wpisy, które nie przeszły kontroli: ${state.ignored}. Nie są używane.`}
            </div>
          )}
          {state.teamRefused && (
            <div className="small" style={{ color: 'var(--warn)' }}>
              Folder dodatków zespołu nie przeszedł kontroli (dowiązanie, zły typ, za duży plik albo nieczytelny
              index.json), więc jest pomijany.
            </div>
          )}
        </div>
      )}

      {!state && (
        <div className="empty">
          <Spinner />
        </div>
      )}
      {state && !shown.length && (
        <Empty
          icon={<Plus />}
          title="Nic tu jeszcze nie ma"
          text={`Dla zakresu „${label(picked)}” nie dodano jeszcze niczego. Użyj przycisków powyżej.`}
        />
      )}

      {ADDITION_KINDS.map((kind) => {
        const rows = shown.filter((i) => i.kind === kind)
        if (!rows.length) return null
        return (
          <div key={kind} className="card" style={{ padding: 0 }}>
            <div className="pane-head">
              {KIND_LABEL[kind]} ({rows.length})
              {kind === 'prompt' && (
                <span className="grow row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                  <span className="tiny muted">Wyślij do:</span>
                  <Choice
                    label="Panel agenta, do którego idą prompty"
                    value={pane?.id}
                    onChange={setTarget}
                    disabled={!panes.length}
                    placeholder="brak otwartych paneli agentów"
                    options={panes.map((t) => ({ value: t.id, label: t.title }))}
                  />
                </span>
              )}
            </div>
            {rows.map((i) => (
              <div key={i.id} className="plugin-row">
                <Switch
                  on={i.enabled}
                  disabled={!projectId}
                  label={i.enabled ? `Wyłącz ${i.name} dla projektu` : `Włącz ${i.name} dla projektu`}
                  onChange={(v) => enable(i, v)}
                />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <strong translate="no">{i.name}</strong>
                    <span className="badge">{label(i.scope)}</span>
                    {!sameScope(i.scope, picked) && <span className="tiny muted">z szerszego zakresu</span>}
                    {i.location === 'team' && (
                      <span className="badge accent" title={state?.teamDir}>
                        {i.writable ? tr('zespół') : `${tr('zespół')} · ${tr('tylko do odczytu')}`}
                      </span>
                    )}
                    {i.tokens !== undefined && (
                      <span
                        className="badge"
                        title="Szacunek: znaki podzielone przez cztery"
                      >{`~${i.tokens} tokenów`}</span>
                    )}
                    {i.changed && <span className="badge warn">zmieniony, odkąd go włączono</span>}
                  </div>
                  {i.changed && (
                    <div className="small" style={{ color: 'var(--warn)' }}>
                      {kind === 'skill'
                        ? 'Zapisany skill jest nowszy niż kopia w projekcie. Włącz go ponownie, żeby podmienić kopię.'
                        : 'Treść zmieniła się poza aplikacją, więc dodatek jest wyłączony. Przeczytaj go i włącz ponownie.'}
                    </div>
                  )}
                  {i.description && (
                    <div className="small muted" translate="no">
                      {i.description}
                    </div>
                  )}
                  <div
                    translate="no"
                    className="small clamp-2"
                    style={{
                      fontFamily: kind === 'command' || kind === 'mcp' ? 'var(--mono)' : undefined,
                      whiteSpace: 'pre-wrap'
                    }}
                  >
                    {preview(i)}
                  </div>
                  <div className="tiny muted">
                    {originText(i)} · {ago(i.addedAt)}
                  </div>
                </div>
                {kind === 'prompt' && (
                  <Button size="sm" isDisabled={!pane} onPress={() => void send(i)}>
                    <Send /> Wyślij
                  </Button>
                )}
                {kind === 'command' && (
                  <Tooltip content={!i.enabled ? 'Najpierw włącz dla projektu' : undefined}>
                    <Button
                      variant="outline"
                      size="sm"
                      isDisabled={!projectId || !i.enabled}

                      onPress={() => setConfirm({ kind: 'command', item: i })}
                    >
                      <Play /> Uruchom…
                    </Button>
                  </Tooltip>
                )}
                {kind === 'mcp' && (
                  <Button
                    variant="outline"
                    size="sm"
                    isDisabled={Boolean(projectId) && !i.enabled}
                    onPress={() => setConfirm({ kind: 'mcp', item: i })}
                  >
                    <Server /> Zapisz w agencie…
                  </Button>
                )}
                <Tooltip content="Sprawdź, nic nie zmieniając">
                  <IconButton
                    label={`Sprawdź ${i.name}`}
                    tooltip={false}
                    size="sm"

                    onPress={() => runCheck(i)}
                  >
                    <ShieldCheck />
                  </IconButton>
                </Tooltip>
                <Tooltip content="Zmień">
                  <IconButton
                    label={`Zmień ${i.name}`}
                    tooltip={false}
                    size="sm"

                    isDisabled={!i.writable}
                    onPress={() => setEditor(draftOf(i))}
                  >
                    <Pencil />
                  </IconButton>
                </Tooltip>
                <Tooltip content="Eksportuj ten dodatek">
                  <IconButton
                    label={`Eksportuj ${i.name}`}
                    tooltip={false}
                    size="sm"

                    onPress={() => exportOne([i.id])}
                  >
                    <Download />
                  </IconButton>
                </Tooltip>
                <Tooltip content="Usuń">
                  <IconButton
                    label={`Usuń ${i.name}`}
                    tooltip={false}
                    variant="danger"
                    size="sm"

                    isDisabled={!i.writable}
                    onPress={() => setConfirm({ kind: 'remove', item: i })}
                  >
                    <Trash2 />
                  </IconButton>
                </Tooltip>
              </div>
            ))}
          </div>
        )
      })}

      {state && (
        <div className="tiny muted">
          Twoje dodatki: <code>{state.userDir}</code>
          {state.teamDir && (
            <>
              {' '}
              · zespół: <code>{state.teamDir}</code>
              {state.teamWritable ? '' : ' (tylko do odczytu)'}
            </>
          )}
          {loading && (
            <>
              {' '}
              <Spinner />
            </>
          )}
        </div>
      )}

      {editor && (
        <Editor
          draft={editor}
          state={state}
          projectId={projectId}
          projectName={projectName}
          onClose={() => setEditor(undefined)}
          onSaved={() => void load()}
        />
      )}
      {confirm?.kind === 'command' && projectId && (
        <CommandConfirm
          item={confirm.item}
          projectId={projectId}
          projectName={projectName}
          onClose={() => setConfirm(undefined)}
        />
      )}
      {confirm?.kind === 'mcp' && (
        <McpApply
          item={confirm.item}
          projectId={projectId}
          projectName={projectName}
          onClose={() => setConfirm(undefined)}
        />
      )}
      {confirm?.kind === 'remove' && (
        <Modal
          title={`Usunąć „${confirm.item.name}”?`}
          onClose={() => setConfirm(undefined)}
          footer={
            <>
              <Button variant="outline" onPress={() => setConfirm(undefined)}>
                Anuluj
              </Button>
              <Button
                variant="danger"
                onPress={() =>
                  void attempt(
                    async () => (
                      await api.additionRemove(confirm.item.id, projectId),
                      setConfirm(undefined),
                      await load()
                    ),
                    'Usunięto.'
                  )
                }
              >
                Usuń
              </Button>
            </>
          }
        >
          <div className="small">
            {confirm.item.location === 'team'
              ? 'To dodatek zespołu: znika z folderu repozytorium i trzeba go zacommitować.'
              : 'Dodatek znika z Twojego folderu danych.'}{' '}
            Kopie skilla w projektach zostają, jeśli były włączone gdzie indziej.
          </div>
        </Modal>
      )}
      {checked && (
        <Modal
          title={`Wynik sprawdzenia „${checked.item.name}”`}
          onClose={() => setChecked(undefined)}
          footer={
            <Button variant="outline" onPress={() => setChecked(undefined)}>
              Zamknij
            </Button>
          }
        >
          <div className="col small" style={{ gap: 6 }}>
            <strong style={{ color: checked.result.ok ? 'var(--ok)' : 'var(--warn)' }}>
              {checked.result.ok ? 'Wszystko w porządku.' : 'Znaleziono problemy.'}
            </strong>
            {checked.result.problems.map((t) => (
              <div key={t} style={{ color: 'var(--warn)' }}>
                {t}
              </div>
            ))}
            {checked.result.passed.map((t) => (
              <div key={t} className="muted">
                {t}
              </div>
            ))}
            <div className="tiny muted">
              Sprawdzenie nic nie zmienia, nie uruchamia serwera MCP ani żadnego polecenia.
            </div>
          </div>
        </Modal>
      )}
      {importing && (
        <ImportConfirm
          preview={importing}
          projectId={projectId}
          onClose={() => setImporting(undefined)}
          onDone={() => void load()}
        />
      )}
    </div>
  )
}
