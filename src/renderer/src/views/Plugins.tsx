/*
 * This component lists installed and available plugins and their management actions.
 * The renderer uses it to search, install, update, and remove plugin integrations.
 *
 * At start it shows the plugins that fit the work in Skribly best: design, code review, documents. Ready
 * servers can be added with one click, and everything can be changed before saving.
 */

import {
  Blocks,
  Download,
  Plus,
  Puzzle,
  ExternalLink,
  FileArchive,
  FolderOpen,
  Palette,
  PenTool,
  RefreshCw,
  Search,
  Server,
  Trash2,
  Wand2
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  AgentId,
  ClaudePlugin,
  DesignDownload,
  McpAgent,
  McpServer,
  McpSpec,
  McpTestResult,
  PluginCatalog,
  PluginScope
} from '@shared/types'
import { AgentAvatar, AGENT_NAMES, Empty, Modal, Spinner, Switch } from '../components/ui'
import { Segmented } from '@skribly/ui/navigation'
import { api, on } from '../lib/api'
import { ago } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { CardGrid } from '../components/CardGrid'
import { CursorPanel } from '../components/CursorPanel'
import { tr } from '../i18n'
import { McpCopyButton, McpCopyDialog, McpTestButton, McpTestDialog, testBadge } from '../components/McpHealth'
import { AdditionsPanel } from '../components/AdditionsPanel'
import { Button, IconButton } from '@skribly/ui/actions'
import { Checkbox, Input, Select } from '@skribly/ui/forms'

type Tab = 'plugins' | 'mcp' | 'extensions' | 'design' | 'cursor'

const SURFACE: Record<string, string> = { claude_code: 'Claude Code', cowork: 'Cowork', claude_ai: 'claude.ai' }
const SCOPE: Record<PluginScope, string> = { user: 'wszędzie', project: 'projekt (repo)', local: 'projekt (tylko ja)' }

const FEATURED = [
  'frontend-design',
  'figma',
  'design',
  'canva',
  'superpowers',
  'pr-review-toolkit',
  'feature-dev',
  'code-review',
  'document-skills',
  'security-guidance',
  'playwright',
  'context7',
  'commit-commands',
  'github',
  'sentry',
  'linear',
  'atlassian',
  'notion'
]

const FILTERS: Array<{ id: string; label: string; test: RegExp }> = [
  { id: 'design', label: 'Design', test: /design|figma|canva|ui\b|ux|brand|icon|color|motion|animat/i },
  { id: 'code', label: 'Kod i review', test: /review|test|debug|refactor|feature|commit|\bpr\b|lint|tdd|security/i },
  { id: 'docs', label: 'Dokumenty', test: /doc|pdf|pptx|xlsx|word|slide|markdown|report/i },
  {
    id: 'tools',
    label: 'Integracje',
    test: /mcp|slack|jira|linear|github|gitlab|notion|sentry|stripe|supabase|vercel|aws|database/i
  }
]

const CLAUDE_LINKS = [
  {
    label: 'Claude Design',
    url: 'https://claude.ai/design',
    icon: <PenTool />,
    text: 'Prototypy, ekrany i prezentacje, które potem wdrożysz w kodzie.'
  },
  {
    label: 'Artefakty',
    url: 'https://claude.ai/artifacts',
    icon: <Blocks />,
    text: 'Strony i aplikacje zbudowane z Claude.'
  },
  {
    label: 'Claude Code w sieci',
    url: 'https://claude.ai/code',
    icon: <Server />,
    text: 'Sesje Claude Code w chmurze na Twoich repozytoriach.'
  },
  {
    label: 'Zaplanowane',
    url: 'https://claude.ai/scheduled',
    icon: <RefreshCw />,
    text: 'Zadania uruchamiane cyklicznie.'
  },
  {
    label: 'Dostosuj',
    url: 'https://claude.ai/customize',
    icon: <Palette />,
    text: 'Skille, konektory i wtyczki konta claude.ai.'
  }
]

function PluginsTab({ projectId }: { projectId?: string }) {
  const [catalog, setCatalog] = useState<PluginCatalog>()
  const [loading, setLoading] = useState(false)
  const [scope, setScope] = useState<PluginScope>('user')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('featured')
  const [limit, setLimit] = useState(48)
  const [busy, setBusy] = useState('')

  const load = useCallback(
    async (force = false) => {
      setLoading(true)
      try {
        setCatalog(await api.pluginsCatalog(projectId, force))
      } catch (e) {
        useApp.getState().toast('error', (e as Error).message)
      } finally {
        setLoading(false)
      }
    },
    [projectId]
  )
  useEffect(() => {
    void load()
  }, [load])

  const act = (id: string, fn: () => Promise<unknown>, ok: string) =>
    attempt(async () => {
      setBusy(id)
      try {
        await fn()
        await load(true)
      } finally {
        setBusy('')
      }
    }, ok)

  const shown = useMemo(() => {
    const all = catalog?.available || []
    const q = query.trim().toLowerCase()
    if (q) return all.filter((p) => `${p.name} ${p.title} ${p.description}`.toLowerCase().includes(q))
    if (filter === 'featured')
      return FEATURED.map((n) => all.find((p) => p.name === n)).filter((p): p is ClaudePlugin => Boolean(p))
    if (filter === 'all') return all
    const f = FILTERS.find((x) => x.id === filter)
    return f ? all.filter((p) => f.test.test(`${p.name} ${p.title} ${p.description}`)) : all
  }, [catalog, query, filter])

  const installed = catalog?.installed || []
  const needsProject = scope !== 'user' && !projectId

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row wrap">
        <span className="small muted">Instaluj i włączaj dla:</span>
        <Segmented<PluginScope>
          label="Zakres"
          size="sm"
          value={scope}
          onChange={setScope}
          options={(Object.keys(SCOPE) as PluginScope[]).map((s) => ({ value: s, label: SCOPE[s] }))}
        />
        <span className="grow" />
        {catalog?.cli ? (
          <span className="badge ok" title={catalog.cli}>
            Claude Code CLI wykryty
          </span>
        ) : (
          catalog && <span className="badge warn">bez Claude Code CLI</span>
        )}
        <Button variant="outline" size="sm" onPress={() => void load(true)} isDisabled={loading}>
          {loading ? <Spinner /> : <RefreshCw />} Odśwież
        </Button>
      </div>
      {catalog?.error && (
        <div className="card flat small" style={{ color: 'var(--warn)' }}>
          {catalog.error}
        </div>
      )}
      {needsProject && (
        <div className="small" style={{ color: 'var(--warn)' }}>
          Ten zakres zapisuje ustawienia w katalogu projektu — wybierz projekt na górnym pasku.
        </div>
      )}

      <div className="card" style={{ padding: 0 }} data-tour="plugins-list">
        <div className="pane-head">Zainstalowane ({installed.length})</div>
        {!catalog && (
          <div className="empty">
            <Spinner />
          </div>
        )}
        {catalog && !installed.length && (
          <div className="muted small" style={{ padding: 14 }}>
            Nie masz jeszcze wtyczek Claude Code. Zacznij od polecanych poniżej — np. <strong>frontend-design</strong>{' '}
            albo <strong>Figma</strong>.
          </div>
        )}
        {installed.map((p) => (
          <div key={`${p.id}:${p.scope}`} className="plugin-row">
            <Switch
              on={p.enabled}
              disabled={busy === p.id}
              label={p.enabled ? `Wyłącz ${p.title}` : `Włącz ${p.title}`}
              onChange={(v) =>
                void act(
                  p.id,
                  () => api.pluginToggle({ id: p.id, enabled: v, scope: p.scope || scope, projectId }),
                  v ? `Włączono ${p.title}. Działa od następnej sesji Claude Code.` : `Wyłączono ${p.title}.`
                )
              }
            />
            <div className="grow">
              <div className="row wrap-ids" style={{ gap: 6 }}>
                <strong>{p.title}</strong>
                <code className="tiny muted">{p.id}</code>
                {p.version && <span className="tiny muted">v{p.version}</span>}
                {p.scope && <span className="badge">{SCOPE[p.scope] ?? p.scope}</span>}
              </div>
              <div className="small muted clamp-2">{p.description}</div>
            </div>
            {busy === p.id && <Spinner />}
            {p.repo && (
              <IconButton
                label="Repozytorium"
                size="sm"

                onPress={() => void api.openExternal(p.repo ?? '')}
              >
                <ExternalLink />
              </IconButton>
            )}
            <IconButton
              label="Odinstaluj"
              variant="danger"
              size="sm"

              isDisabled={!catalog?.cli || busy === p.id}
              onPress={() =>
                void act(
                  p.id,
                  () => api.pluginUninstall({ id: p.id, scope: p.scope || scope, projectId }),
                  `Odinstalowano ${p.title}.`
                )
              }
            >
              <Trash2 />
            </IconButton>
          </div>
        ))}
      </div>

      <div className="toolbar">
        <div className="row" style={{ width: 300 }}>
          <Search size={14} color="var(--muted)" />
          <Input
            className="grow"
            placeholder={`Szukaj w ${catalog?.available.length || ''} wtyczkach`}
            value={query}
            onChange={(e) => (setQuery(e.target.value), setLimit(48))}
          />
        </div>
        <Segmented
          label="Filtr wtyczek"
          size="sm"
          value={query ? '' : filter}
          onChange={(id) => (setFilter(id), setQuery(''), setLimit(48))}
          options={[{ id: 'featured', label: 'Polecane' }, ...FILTERS, { id: 'all', label: 'Wszystkie' }].map((f) => ({
            value: f.id,
            label: f.label
          }))}
        />
      </div>
      <div className="grid cols-3">
        {shown.slice(0, limit).map((p) => (
          <div key={p.id} className="card col" style={{ gap: 8 }}>
            <div className="row">
              <strong className="grow ellipsis">{p.title}</strong>
              {p.repo && (
                <IconButton
                  label="Repozytorium"
                  size="sm"

                  onPress={() => void api.openExternal(p.repo ?? '')}
                >
                  <ExternalLink />
                </IconButton>
              )}
            </div>
            <code className="tiny muted">{p.name}</code>
            <div className="small muted clamp-3" style={{ lineHeight: 1.5 }}>
              {p.description || 'Brak opisu.'}
            </div>
            <div className="row wrap" style={{ gap: 4, marginTop: 'auto' }}>
              {p.surfaces.map((s) => (
                <span key={s} className="badge">
                  {SURFACE[s] || s}
                </span>
              ))}
              <span className="grow" />
              <Button
                size="sm"
                isDisabled={!catalog?.cli || needsProject || !!busy}
                onPress={() =>
                  void act(
                    p.id,
                    () => api.pluginInstall({ id: p.id, scope, projectId }),
                    `Zainstalowano ${p.title} (${SCOPE[scope]}).`
                  )
                }
              >
                {busy === p.id ? <Spinner /> : <Download />} Zainstaluj
              </Button>
            </div>
          </div>
        ))}
      </div>
      {shown.length > limit && (
        <Button variant="outline" style={{ alignSelf: 'center' }} onPress={() => setLimit(limit + 48)}>
          Pokaż więcej ({shown.length - limit})
        </Button>
      )}
      {catalog && !shown.length && (
        <Empty
          icon={<Blocks />}
          title="Nic nie znaleziono"
          text={query ? `Żadna wtyczka nie pasuje do „${query}”.` : 'W tej kategorii nie ma wtyczek.'}
        >
          <Button variant="outline" onPress={() => (setQuery(''), setFilter('all'))}>
            Pokaż wszystkie wtyczki
          </Button>
        </Empty>
      )}
    </div>
  )
}

const MCP_PRESETS: Array<{ label: string; text: string; spec: McpSpec }> = [
  {
    label: 'Chrome DevTools',
    text: 'Agent steruje przeglądarką, czyta konsolę i sieć',
    spec: { name: 'chrome-devtools', transport: 'stdio', command: 'npx', args: ['-y', 'chrome-devtools-mcp@latest'] }
  },
  {
    label: 'Playwright',
    text: 'Testy i nawigacja w przeglądarce',
    spec: { name: 'playwright', transport: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'] }
  },
  {
    label: 'Context7',
    text: 'Aktualna dokumentacja bibliotek',
    spec: { name: 'context7', transport: 'stdio', command: 'npx', args: ['-y', '@upstash/context7-mcp'] }
  },
  {
    label: 'Skribly',
    text: 'Agent czyta stan agentów i projektów, nic nie zmienia',
    spec: { name: 'skribly', transport: 'stdio', command: 'skribly', args: ['mcp'] }
  },
  {
    label: 'Skribly z zapisem',
    text: 'Agent uruchamia i odpytuje innych agentów',
    spec: { name: 'skribly', transport: 'stdio', command: 'skribly', args: ['mcp', '--allow-writes'] }
  },
  {
    label: 'Figma (Dev Mode)',
    text: 'Lokalny serwer aplikacji Figma',
    spec: { name: 'figma', transport: 'http', url: 'http://127.0.0.1:3845/mcp' }
  },
  {
    label: 'Sentry',
    text: 'Błędy produkcyjne',
    spec: { name: 'sentry', transport: 'http', url: 'https://mcp.sentry.dev/mcp' }
  },
  {
    label: 'Atlassian',
    text: 'Jira i Confluence',
    spec: { name: 'atlassian', transport: 'sse', url: 'https://mcp.atlassian.com/v1/sse' }
  },
  {
    label: 'Linear',
    text: 'Zadania Linear',
    spec: { name: 'linear', transport: 'sse', url: 'https://mcp.linear.app/sse' }
  }
]

const kv = (text: string): Record<string, string> =>
  Object.fromEntries(
    text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && /[=:]/.test(l))
      .map((l) => {
        const at = l.search(/[=:]/)
        return [l.slice(0, at).trim(), l.slice(at + 1).trim()]
      })
  )
const splitArgs = (text: string): string[] =>
  (text.match(/"[^"]*"|'[^']*'|\S+/g) || []).map((a) => a.replace(/^["']|["']$/g, ''))

function AddMcp({ projectId, onClose, onDone }: { projectId?: string; onClose: () => void; onDone: () => void }) {
  const [agents, setAgents] = useState<McpAgent[]>(['claude'])
  const [scope, setScope] = useState<PluginScope>('user')
  const [spec, setSpec] = useState<McpSpec>({ name: '', transport: 'stdio', command: '', args: [] })
  const [args, setArgs] = useState('')
  const [pairs, setPairs] = useState('')
  const [busy, setBusy] = useState(false)
  const pick = (p: McpSpec) => (setSpec(p), setArgs((p.args || []).join(' ')), setPairs(''))
  const save = () =>
    attempt(async () => {
      setBusy(true)
      try {
        const extra = kv(pairs)
        const full: McpSpec =
          spec.transport === 'stdio'
            ? {
                name: spec.name.trim(),
                transport: 'stdio',
                command: spec.command?.trim(),
                args: splitArgs(args),
                env: extra
              }
            : { name: spec.name.trim(), transport: spec.transport, url: spec.url?.trim(), headers: extra }
        const where = await api.mcpAdd({ agents, scope, projectId, spec: full })
        useApp.getState().toast('ok', `Dodano ${full.name}:\n${where.join('\n')}`)
        onDone()
        onClose()
      } finally {
        setBusy(false)
      }
    })
  return (
    <Modal
      wide
      title="Dodaj serwer MCP"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onPress={onClose}>
            Anuluj
          </Button>
          <Button isDisabled={busy || !spec.name.trim() || !agents.length} onPress={() => void save()}>
            {busy ? <Spinner /> : <Plus />} Dodaj
          </Button>
        </>
      }
    >
      <div className="grid cols-4" style={{ gap: 6 }}>
        {MCP_PRESETS.map((p) => (
          <button
            key={p.label}
            className={`card hover ${spec.name === p.spec.name && String(spec.args) === String(p.spec.args) ? 'active' : ''}`}
            style={{ padding: 8, textAlign: 'start' }}
            onClick={() => pick(p.spec)}
          >
            <div style={{ fontWeight: 600 }}>{p.label}</div>
            <div className="tiny muted">{p.text}</div>
          </button>
        ))}
      </div>
      {spec.args?.includes('--allow-writes') && (
        <p className="small muted">
          Z --allow-writes każde narzędzie, które coś zmienia, najpierw pyta Cię w oknie Skribly i działa dopiero po
          Twojej zgodzie.
        </p>
      )}
      <div className="row wrap">
        <span className="small muted">Dla:</span>
        {(['claude', 'codex', 'cursor', 'gemini'] as McpAgent[]).map((a) => (
          <Checkbox
            key={a}
            isSelected={agents.includes(a)}
            onChange={(checked) => setAgents(checked ? [...agents, a] : agents.filter((x) => x !== a))}
          >
            <span className="row" style={{ gap: 6 }}>
              <AgentAvatar id={a} size={16} /> {AGENT_NAMES[a]}
            </span>
          </Checkbox>
        ))}
      </div>
      <div className="row wrap">
        <span className="small muted">Zakres:</span>
        <Segmented<PluginScope>
          label="Zakres"
          size="sm"
          value={scope}
          onChange={setScope}
          options={(Object.keys(SCOPE) as PluginScope[]).map((s) => ({ value: s, label: SCOPE[s] }))}
        />
        {agents.includes('codex') && scope !== 'user' && (
          <span className="tiny muted">Codex zapisze serwer w konfiguracji użytkownika.</span>
        )}
      </div>
      <div className="grid cols-3" style={{ gap: 10 }}>
        <label className="field">
          <span>Nazwa</span>
          <Input
            value={spec.name}
            onChange={(e) => setSpec({ ...spec, name: e.target.value })}
            placeholder="np. postgres"
          />
        </label>
        <Select
          label="Transport"
          items={[
            { id: 'stdio', label: 'stdio (lokalny program)' },
            { id: 'http', label: 'HTTP (streamable)' },
            { id: 'sse', label: 'SSE' }
          ]}
          selectedKey={spec.transport}
          onSelectionChange={(k) => setSpec({ ...spec, transport: String(k) as McpSpec['transport'] })}
        />
        {spec.transport === 'stdio' ? (
          <label className="field">
            <span>Polecenie</span>
            <Input
              value={spec.command || ''}
              onChange={(e) => setSpec({ ...spec, command: e.target.value })}
              placeholder="npx"
            />
          </label>
        ) : (
          <label className="field">
            <span>Adres</span>
            <Input
              value={spec.url || ''}
              onChange={(e) => setSpec({ ...spec, url: e.target.value })}
              placeholder="https://…/mcp"
            />
          </label>
        )}
      </div>
      {spec.transport === 'stdio' && (
        <label className="field">
          <span>Argumenty</span>
          <Input
            style={{ fontFamily: 'var(--mono)' }}
            value={args}
            onChange={(e) => setArgs(e.target.value)}
            placeholder='-y @modelcontextprotocol/server-postgres "postgresql://localhost/db"'
          />
        </label>
      )}
      <label className="field">
        <span>
          {spec.transport === 'stdio'
            ? 'Zmienne środowiskowe (KLUCZ=wartość, jedna na linię)'
            : 'Nagłówki (Nazwa: wartość, jeden na linię)'}
        </span>
        <textarea
          className="sk-textarea"
          rows={3}
          style={{ fontFamily: 'var(--mono)' }}
          value={pairs}
          onChange={(e) => setPairs(e.target.value)}
          placeholder={spec.transport === 'stdio' ? 'API_KEY=…' : 'Authorization: Bearer …'}
        />
      </label>
      <p className="muted small">
        Wartości trafiają do plików konfiguracji agentów (jak przy ich własnych poleceniach „mcp add”). Klucze lepiej
        podawać przez zmienne środowiskowe niż wpisywać na stałe.
      </p>
    </Modal>
  )
}

const key = (s: McpServer) => `${s.agent}|${s.scope}|${s.file}|${s.name}`

function McpTab({ projectId }: { projectId?: string }) {
  const [servers, setServers] = useState<McpServer[]>()
  const [busy, setBusy] = useState('')
  const [adding, setAdding] = useState(false)
  const [testing, setTesting] = useState<McpServer>()
  const [copying, setCopying] = useState<McpServer>()
  const [results, setResults] = useState<Record<string, McpTestResult>>({})
  const load = useCallback(() => api.mcpList(projectId).then(setServers), [projectId])
  useEffect(() => {
    void load().catch((e) => useApp.getState().toast('error', (e as Error).message))
  }, [load])
  const groups = (['claude', 'codex', 'cursor', 'gemini'] as const).map((agent) => ({
    agent,
    list: (servers || []).filter((s) => s.agent === agent)
  }))
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row">
        <span className="grow" />
        <Button onPress={() => setAdding(true)}>
          <Plus /> Dodaj serwer MCP
        </Button>
      </div>
      {adding && <AddMcp projectId={projectId} onClose={() => setAdding(false)} onDone={() => void load()} />}
      {testing && (
        <McpTestDialog
          server={testing}
          projectId={projectId}
          onClose={() => setTesting(undefined)}
          onResult={(r) => setResults((all) => ({ ...all, [key(testing)]: r }))}
        />
      )}
      {copying && (
        <McpCopyDialog
          server={copying}
          projectId={projectId}
          onClose={() => setCopying(undefined)}
          onDone={() => void load()}
        />
      )}
      <p className="muted" style={{ maxWidth: 820 }}>
        Serwery MCP wszystkich agentów w jednym miejscu. Wyłączenie zostawia konfigurację nietkniętą: serwery z{' '}
        <code>.mcp.json</code> wyłączamy w lokalnych ustawieniach Claude Code, w Codexie przez{' '}
        <code>enabled = false</code>, a pozostałe Skribly przechowuje i przywraca po włączeniu. Agent zobaczy zmianę w
        nowej sesji.
      </p>
      {!servers && <Spinner />}
      {groups.map(({ agent, list }) => (
        <div key={agent} className="card" style={{ padding: 0 }}>
          <div className="pane-head" style={{ textTransform: 'none', letterSpacing: 0 }}>
            <AgentAvatar id={agent as AgentId} size={18} />{' '}
            <span className="grow" style={{ color: 'var(--fg)' }}>
              {AGENT_NAMES[agent]}
            </span>{' '}
            <span className="badge">{list.length}</span>
          </div>
          {!list.length && (
            <div className="muted small" style={{ padding: '10px 12px' }}>
              Brak serwerów.
            </div>
          )}
          {list.map((s) => (
            <div key={key(s)} className="plugin-row">
              <Switch
                on={s.enabled}
                disabled={busy === key(s)}
                label={s.enabled ? `Wyłącz ${s.name}` : `Włącz ${s.name}`}
                onChange={(v) =>
                  void attempt(
                    async () => {
                      setBusy(key(s))
                      try {
                        await api.mcpToggle({ server: s, enabled: v, projectId })
                        await load()
                      } finally {
                        setBusy('')
                      }
                    },
                    v ? `Włączono ${s.name}.` : `Wyłączono ${s.name}.`
                  )
                }
              />
              <div className="grow">
                <div className="row" style={{ gap: 6 }}>
                  <strong>{s.name}</strong> <span className="badge">{SCOPE[s.scope]}</span>{' '}
                  <span className="badge info">{s.transport}</span> {testBadge(results[key(s)])}
                </div>
                <div className="tiny muted ellipsis" style={{ fontFamily: 'var(--mono)' }} title={s.file}>
                  {s.target}
                </div>
              </div>
              {busy === key(s) && <Spinner />}
              <McpTestButton name={s.name} onClick={() => setTesting(s)} />
              <McpCopyButton name={s.name} onClick={() => setCopying(s)} />
              <IconButton
                label={`Pokaż plik: ${s.file}`}
                size="sm"

                onPress={() => void api.revealPath(s.file)}
              >
                <FolderOpen />
              </IconButton>
              <IconButton
                label="Usuń serwer"
                variant="danger"
                size="sm"

                onPress={() =>
                  window.confirm(`Usunąć serwer ${s.name} z konfiguracji ${AGENT_NAMES[s.agent]}?`) &&
                  void attempt(
                    async () => (await api.mcpRemove({ server: s, projectId }), await load()),
                    `Usunięto ${s.name}.`
                  )
                }
              >
                <Trash2 />
              </IconButton>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function DesignTab({ projectId }: { projectId?: string }) {
  const { agents, settings, refreshTerminals, set, projects } = useApp()
  const installed = agents.filter((a) => a.installed)
  const [agent, setAgent] = useState<AgentId>(
    installed.find((a) => a.id === 'claude')?.id ||
      installed.find((a) => a.id === settings?.defaultAgent)?.id ||
      installed[0]?.id ||
      'claude'
  )
  const [downloads, setDownloads] = useState<DesignDownload[]>([])
  useEffect(() => {
    void api.designDownloads().then(setDownloads)
    return on('design:download', (d) => {
      setDownloads((all) => [d, ...all.filter((x) => x.file !== d.file)])
      useApp.getState().toast('info', `Pobrano ${d.name} z Claude — wdrożysz go w zakładce Claude Design.`)
    })
  }, [])
  const implement = (file?: string) =>
    attempt(async () => {
      if (!projectId) throw new Error('Wybierz projekt na górnym pasku.')
      const r = await api.designImport({ projectId, agent, file })
      if (!r) return
      await refreshTerminals()
      set({ view: 'agents', focusTerminal: r.terminal.id })
      useApp
        .getState()
        .toast('ok', `Paczka rozpakowana (${r.files} plików) — ${AGENT_NAMES[agent]} przygotowuje plan wdrożenia.`)
    })
  const project = projects.find((p) => p.id === projectId)
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="hero">
        <h1>Claude Design → kod</h1>
        <p>
          Projektuj w Claude Design w karcie Claude (osobny profil, logujesz się raz). Eksport .zip albo HTML pobrany w
          Skribly trafia tutaj, a agent wdraża go w wybranym projekcie z jego komponentami i tokenami — zaczynając od
          planu do akceptacji.
        </p>
        <div className="row wrap" style={{ marginTop: 14 }}>
          <Button onPress={() => set({ view: 'browser', browserOpen: 'https://claude.ai/design' })}>
            <PenTool /> Otwórz Claude Design
          </Button>
          <Button variant="outline" isDisabled={!projectId} onPress={() => void implement()}>
            <FileArchive /> Wybierz paczkę…
          </Button>
          <span className="small muted">Wdroży:</span>
          {installed
            .filter((a) => a.id !== 'aider')
            .map((a) => (
              <Button
                key={a.id}
                variant={agent === a.id ? 'primary' : 'outline'}
                size="sm"
                onPress={() => setAgent(a.id)}
              >
                <AgentAvatar id={a.id} size={16} /> {a.name}
              </Button>
            ))}
        </div>
      </div>
      <div className="card" style={{ padding: 0 }}>
        <div className="pane-head">
          Pobrane z Claude{' '}
          {project && (
            <span className="grow" style={{ textAlign: 'end' }}>
              cel: {project.name}
            </span>
          )}
        </div>
        {!downloads.length && (
          <div className="muted small" style={{ padding: 14 }}>
            Nic jeszcze nie pobrano. W Claude Design wybierz Export → .zip (albo standalone HTML) — plik zapisze się w
            Pobranych/Skribly Design i pojawi się tutaj.
          </div>
        )}
        {downloads.map((d) => (
          <div key={d.file} className="plugin-row">
            <FileArchive size={18} color="var(--accent)" />
            <div className="grow">
              <div className="ellipsis">{d.name}</div>
              <div className="tiny muted">{ago(d.date)}</div>
            </div>
            <IconButton label="Pokaż w folderze" size="sm" onPress={() => void api.revealPath(d.file)}>
              <FolderOpen />
            </IconButton>
            <Button size="sm" isDisabled={!projectId} onPress={() => void implement(d.file)}>
              <Wand2 /> Wdroż
            </Button>
          </div>
        ))}
      </div>
      <h3>Claude w Skribly</h3>
      <CardGrid label={tr('Claude w Skribly')} columns="cols-3">
        {CLAUDE_LINKS.map((l) => (
          <div
            key={l.url}
            className="card hover col"
            role="presentation"
            style={{ gap: 6 }}
            onClick={() => set({ view: 'browser', browserOpen: l.url })}
          >
            <div className="row">
              <span className="badge accent">{l.icon}</span> <strong className="grow">{l.label}</strong>
              <IconButton
                label="Otwórz w przeglądarce systemowej"
                size="sm"

                onPress={() => void api.openExternal(l.url)}
              >
                <ExternalLink />
              </IconButton>
            </div>
            <div className="small muted">{l.text}</div>
          </div>
        ))}
      </CardGrid>
    </div>
  )
}

export default function Plugins() {
  const projectId = useApp((s) => s.projectId)
  const [tab, setTab] = useState<Tab>('plugins')
  return (
    <div className="view">
      <div className="view-head">
        <div className="titles">
          <h1>Wtyczki i MCP</h1>
          <p>
            Wtyczki Claude Code z katalogu Anthropic, serwery MCP Claude, Codexa, Cursora i Gemini oraz most z Claude
            Design do kodu — wszystko włączasz i wyłączasz jednym przełącznikiem.
          </p>
        </div>
        <Segmented<Tab>
          label="Widok"
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'plugins',
              label: (
                <>
                  <Blocks /> Wtyczki Claude
                </>
              )
            },
            {
              value: 'mcp',
              label: (
                <>
                  <Server /> Serwery MCP
                </>
              )
            },
            {
              value: 'extensions',
              label: (
                <>
                  <Puzzle /> Rozszerzenia
                </>
              )
            },
            {
              value: 'design',
              label: (
                <>
                  <PenTool /> Claude Design
                </>
              )
            },
            {
              value: 'cursor',
              label: (
                <>
                  <AgentAvatar id="cursor" size={14} /> Cursor
                </>
              )
            }
          ]}
        />
      </div>
      {tab === 'plugins' && <PluginsTab projectId={projectId} />}
      {tab === 'mcp' && <McpTab projectId={projectId} />}
      {tab === 'extensions' && <AdditionsPanel projectId={projectId} />}
      {tab === 'design' && <DesignTab projectId={projectId} />}
      {tab === 'cursor' && <CursorPanel onOpenMcp={() => setTab('mcp')} />}
    </div>
  )
}
