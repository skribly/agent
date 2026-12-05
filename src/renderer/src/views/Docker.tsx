/*
 * This component displays Docker containers, images, volumes, contexts, and alerts.
 * The renderer uses it to inspect and control Docker resources for the current project.
 *
 * The banner for a stopped Docker shows the commands that start the daemon, checks every few seconds whether
 * it is up, and refreshes when the daemon starts or stops. A container named by a notification is shown
 * (group expanded, filter cleared) and its highlight is removed after a moment.
 */

import {
  AlertTriangle,
  Bell,
  Bot,
  ChevronDown,
  ChevronRight,
  Container,
  Cpu,
  Download,
  ExternalLink,
  FileCode2,
  HardDrive,
  Layers,
  Pause,
  Play,
  Power,
  RefreshCw,
  RotateCw,
  ScrollText,
  Search,
  Square,
  Terminal,
  Trash2
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  DockerAlert,
  DockerComposeAction,
  DockerComposeFile,
  DockerComposeTarget,
  DockerContainer,
  DockerContext,
  DockerImage,
  DockerInfo,
  DockerStats,
  DockerVolume
} from '@shared/types'
import { isProblem } from '@shared/docker'
import { Choice, Empty, Modal, Spinner } from '../components/ui'
import { Segmented } from '@skribly/ui/navigation'
import { scrollMotion } from '../lib/accessibility'
import { api, on, platform } from '../lib/api'
import { ago } from '../lib/format'
import { attempt, useApp } from '../store/app'
import { Button, IconButton } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'
import { Input } from '@skribly/ui/forms'

type Tab = 'containers' | 'images' | 'volumes' | 'alerts'
type Filter = 'all' | 'running' | 'problems'
type Tone = 'running' | 'exited' | 'restarting' | 'unhealthy' | 'paused' | 'stopped'

const TONE_COLOR: Record<Tone, string> = {
  running: 'var(--ok)',
  exited: 'var(--danger)',
  restarting: 'var(--warn)',
  unhealthy: 'var(--danger)',
  paused: 'var(--info, #0891b2)',
  stopped: 'var(--muted)'
}
const TONE_LABEL: Record<Tone, string> = {
  running: 'działa',
  exited: 'awaria',
  restarting: 'restartuje',
  unhealthy: 'unhealthy',
  paused: 'wstrzymany',
  stopped: 'zatrzymany'
}
const RANK: Record<Tone, number> = { unhealthy: 5, exited: 4, restarting: 3, paused: 2, running: 1, stopped: 0 }
const ALERT_LABEL: Record<DockerAlert['kind'], string> = {
  crash: 'awaria',
  oom: 'brak pamięci',
  unhealthy: 'unhealthy',
  'restart-loop': 'pętla restartów'
}

function tone(c: DockerContainer): Tone {
  if (c.health === 'unhealthy') return 'unhealthy'
  if (c.state === 'restarting') return 'restarting'
  if (c.state === 'paused') return 'paused'
  if (c.state === 'running') return 'running'
  return isProblem(c) ? 'exited' : 'stopped'
}

const Dot = ({ t, title }: { t: Tone; title?: string }) => (
  <span
    className={`status-dot ${t === 'running' ? 'working' : ''}`}
    style={{ background: TONE_COLOR[t] }}
    title={title || TONE_LABEL[t]}
  />
)

const uptime = (c: DockerContainer): string =>
  c.status
    .replace(/\s*\((healthy|unhealthy|health: starting|Paused)\)/gi, '')
    .replace(/^Up /, '')
    .trim()

const portUrl = (p: DockerContainer['ports'][number]): string | undefined =>
  p.hostPort && p.proto === 'tcp' ? `http://localhost:${p.hostPort}` : undefined

function startHints(info: DockerInfo): string[] {
  const list: string[] = []
  if (info.engines.includes('OrbStack')) list.push('open -a OrbStack')
  if (info.engines.includes('Docker Desktop'))
    list.push(platform === 'win32' ? 'Uruchom Docker Desktop z menu Start' : 'open -a Docker')
  if (info.engines.includes('colima')) list.push('colima start')
  if (platform === 'linux') list.push('sudo systemctl start docker')
  return list
}

function Banner({ info, onRetry }: { info: DockerInfo; onRetry: () => void }) {
  const [busy, setBusy] = useState(false)
  if (!info.installed) {
    return (
      <div className="card col" style={{ gap: 10, borderColor: 'var(--warn)' }}>
        <div className="row">
          <AlertTriangle color="var(--warn)" /> <strong>Nie znaleziono Dockera</strong>
        </div>
        <div className="small muted">
          Skribly szuka polecenia <code>docker</code> w PATH i w katalogach Docker Desktop, OrbStack, colima i Rancher
          Desktop. Zainstaluj jedno z nich i odśwież widok.
        </div>
        <div className="row wrap">
          <Button
            variant="outline"
            size="sm"
            onPress={() => void api.openExternal('https://www.docker.com/products/docker-desktop/')}
          >
            <ExternalLink /> Docker Desktop
          </Button>
          {platform === 'darwin' && (
            <Button variant="outline" size="sm" onPress={() => void api.openExternal('https://orbstack.dev/download')}>
              <ExternalLink /> OrbStack
            </Button>
          )}
          {platform !== 'win32' && <code className="small">brew install colima docker && colima start</code>}
          <span className="grow" />
          <Button variant="outline" size="sm" onPress={onRetry}>
            <RefreshCw /> Sprawdź ponownie
          </Button>
        </div>
      </div>
    )
  }
  const hints = startHints(info)
  return (
    <div className="card col" style={{ gap: 10, borderColor: 'var(--warn)' }}>
      <div className="row">
        <AlertTriangle color="var(--warn)" /> <strong>Docker nie działa</strong>{' '}
        {info.clientVersion && (
          <span className="tiny muted">
            CLI {info.clientVersion}
            {info.context ? ` · kontekst ${info.context}` : ''}
          </span>
        )}
      </div>
      <div className="small muted">
        Demon Dockera nie odpowiada{info.error ? `: ${info.error}` : '.'} Uruchom silnik kontenerów — widok odświeży się
        sam, gdy demon wstanie.
      </div>
      <div className="row wrap">
        {hints.map((h) => (
          <code key={h} className="small">
            {h}
          </code>
        ))}
        <span className="grow" />
        {info.engines.length > 0 && platform !== 'linux' && (
          <Button
            size="sm"
            isDisabled={busy}
            onPress={() =>
              void attempt(async () => {
                setBusy(true)
                try {
                  const msg = await api.dockerStart()
                  useApp.getState().toast('info', msg)
                  setTimeout(onRetry, 8000)
                } finally {
                  setBusy(false)
                }
              })
            }
          >
            {busy ? <Spinner /> : <Power />} Uruchom {info.engines.find((e) => e !== 'systemd')}
          </Button>
        )}
        <Button variant="outline" size="sm" onPress={onRetry}>
          <RefreshCw /> Sprawdź ponownie
        </Button>
      </div>
    </div>
  )
}

function LogsModal({ c, onClose, onFollow }: { c: DockerContainer; onClose: () => void; onFollow: () => void }) {
  const [text, setText] = useState<string>()
  const [tail, setTail] = useState(200)
  const box = useRef<HTMLPreElement>(null)
  useEffect(() => {
    setText(undefined)
    api.dockerLogs(c.id, tail).then(setText, (e: Error) => setText(`Błąd: ${e.message}`))
  }, [c.id, tail])
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [text])
  return (
    <Modal
      wide
      title={<>Logi: {c.name}</>}
      onClose={onClose}
      footer={
        <>
          <Choice
            label="Liczba linii"
            value={String(tail)}
            onChange={(value) => setTail(Number(value))}
            options={[100, 200, 500, 2000].map((n) => ({ value: String(n), label: `ostatnie ${n} linii` }))}
          />
          <span className="grow" />
          <Button variant="outline" onPress={onClose}>
            Zamknij
          </Button>
          <Button onPress={onFollow}>
            <Terminal /> Śledź w terminalu
          </Button>
        </>
      }
    >
      {text === undefined ? (
        <div className="empty">
          <Spinner />
        </div>
      ) : (
        <pre
          ref={box}
          className="mono"
          style={{
            maxHeight: '60vh',
            overflow: 'auto',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
            margin: 0,
            fontSize: 11.5
          }}
        >
          {text.trim() || '(brak logów)'}
        </pre>
      )}
    </Modal>
  )
}

interface Group {
  key: string
  project?: string
  list: DockerContainer[]
  target?: DockerComposeTarget
}

function ContainerRow({
  c,
  stats,
  focused,
  busy,
  act,
  openLogs,
  openTerm,
  fix,
  openPort
}: {
  c: DockerContainer
  stats?: DockerStats
  focused: boolean
  busy: boolean
  act: (c: DockerContainer, action: 'start' | 'stop' | 'restart' | 'remove' | 'pause' | 'unpause') => void
  openLogs: (c: DockerContainer) => void
  openTerm: (c: DockerContainer, mode: 'logs' | 'shell') => void
  fix: (c: DockerContainer) => void
  openPort: (url: string) => void
}) {
  const t = tone(c)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: 'center', behavior: scrollMotion() })
  }, [focused])
  const running = c.state === 'running' || c.state === 'restarting'
  return (
    <div
      ref={ref}
      className="plugin-row"
      style={{
        gap: 10,
        ...(focused ? { background: 'var(--selection)', boxShadow: 'inset 3px 0 0 var(--accent)' } : {})
      }}
    >
      <Dot t={t} title={`${TONE_LABEL[t]} — ${c.status}`} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="row" style={{ gap: 6, minWidth: 0 }}>
          <strong className="ellipsis">{c.service || c.name}</strong>
          {c.service && c.service !== c.name && <code className="tiny muted ellipsis">{c.name}</code>}
          {c.health && (
            <span className={`badge ${c.health === 'healthy' ? 'ok' : c.health === 'unhealthy' ? 'danger' : 'warn'}`}>
              {c.health}
            </span>
          )}
          {t === 'exited' && c.exitCode !== undefined && <span className="badge danger">kod {c.exitCode}</span>}
          {c.state === 'restarting' && <span className="badge warn">restartuje</span>}
        </div>
        <div className="row wrap tiny muted" style={{ gap: 8 }}>
          <span className="ellipsis" style={{ maxWidth: 260 }} title={c.image}>
            {c.image}
          </span>
          <span>{running ? `działa ${uptime(c)}` : c.status}</span>
          {c.ports
            .filter((p) => p.hostPort)
            .map((p) => {
              const url = portUrl(p)
              return url ? (
                <a
                  key={`${p.hostPort}-${p.containerPort}`}
                  href={url}
                  onClick={(e) => (e.preventDefault(), openPort(url))}
                  title={`Otwórz ${url} w przeglądarce Skribly`}
                >
                  :{p.hostPort}→{p.containerPort}
                </a>
              ) : (
                <span key={`${p.hostPort}-${p.containerPort}-${p.proto}`}>
                  :{p.hostPort}→{p.containerPort}/{p.proto}
                </span>
              )
            })}
          {stats && (
            <span title={`Pamięć ${stats.memUsage}`}>
              <Cpu size={11} /> {stats.cpu.toFixed(1)}% · {stats.memUsage.split('/')[0].trim()} (
              {stats.memPerc.toFixed(1)}%)
            </span>
          )}
        </div>
      </div>
      {busy && <Spinner />}
      {isProblem(c) && (
        <Tooltip content="Wyślij logi i podsumowanie inspect do agenta z prośbą o diagnozę">
          <Button
            variant="outline"
            size="sm"

            onPress={() => fix(c)}
          >
            <Bot /> Napraw z agentem
          </Button>
        </Tooltip>
      )}
      {c.state === 'running' && (
        <IconButton label="Otwórz powłokę (docker exec)" size="sm" onPress={() => openTerm(c, 'shell')}>
          <Terminal />
        </IconButton>
      )}
      <IconButton label="Logi" size="sm" onPress={() => openLogs(c)}>
        <ScrollText />
      </IconButton>
      {c.state === 'paused' ? (
        <IconButton label="Wznów" size="sm" isDisabled={busy} onPress={() => act(c, 'unpause')}>
          <Play />
        </IconButton>
      ) : c.state === 'running' ? (
        <IconButton label="Wstrzymaj" size="sm" isDisabled={busy} onPress={() => act(c, 'pause')}>
          <Pause />
        </IconButton>
      ) : null}
      <IconButton
        label="Restart"
        size="sm"

        isDisabled={busy || c.state === 'paused'}
        onPress={() => act(c, 'restart')}
      >
        <RotateCw />
      </IconButton>
      {running || c.state === 'paused' ? (
        <IconButton label="Zatrzymaj" size="sm" isDisabled={busy} onPress={() => act(c, 'stop')}>
          <Square />
        </IconButton>
      ) : (
        <IconButton label="Uruchom" size="sm" isDisabled={busy} onPress={() => act(c, 'start')}>
          <Play />
        </IconButton>
      )}
      <IconButton
        label="Usuń kontener"
        variant="danger"
        size="sm"

        isDisabled={busy}
        onPress={() => act(c, 'remove')}
      >
        <Trash2 />
      </IconButton>
    </div>
  )
}

function ComposeBar({
  files,
  busy,
  run
}: {
  files: DockerComposeFile[]
  busy: string
  run: (target: DockerComposeTarget, action: DockerComposeAction, label: string) => void
}) {
  if (!files.length) return null
  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="pane-head">
        <FileCode2 size={14} /> Compose w projekcie
      </div>
      {files.map((f) => {
        const target = { files: [f.path], project: f.project }
        const key = (a: string) => `compose:${f.path}:${a}`
        return (
          <div key={f.path} className="plugin-row">
            <div className="grow">
              <code className="small">{f.file}</code> <span className="tiny muted">projekt {f.project}</span>
            </div>
            {busy.startsWith(`compose:${f.path}`) && <Spinner />}
            <Tooltip content="docker compose up -d">
              <Button size="sm" isDisabled={!!busy} onPress={() => run(target, 'up', `${f.project}: up -d`)}>
                <Play /> Up
              </Button>
            </Tooltip>
            <Button
              variant="outline"
              size="sm"
              isDisabled={!!busy}
              onPress={() => run(target, 'restart', `${f.project}: restart`)}
            >
              <RotateCw /> Restart
            </Button>
            <Button
              variant="outline"
              size="sm"
              isDisabled={!!busy}
              onPress={() => run(target, 'pull', `${f.project}: pull`)}
            >
              <Download /> Pull
            </Button>
            <Button
              variant="outline"
              size="sm"
              isDisabled={!!busy}
              onPress={() => run(target, 'ps', `${f.project}: ps`)}
            >
              ps
            </Button>
            <Button
              variant="danger"
              size="sm"
              isDisabled={!!busy}
              onPress={() =>
                window.confirm(
                  `Zatrzymać i usunąć kontenery projektu ${f.project} (docker compose down)? Wolumeny zostaną.`
                ) && run(target, 'down', `${f.project}: down`)
              }
              data-busy={key('down')}
            >
              <Square /> Down
            </Button>
          </div>
        )
      })}
    </div>
  )
}

function ContainersTab({ info }: { info: DockerInfo }) {
  const { projectId, projects, dockerFocus, set, refreshTerminals } = useApp()
  const [list, setList] = useState<DockerContainer[]>()
  const [error, setError] = useState('')
  const [stats, setStats] = useState<Map<string, DockerStats>>()
  const [statsBusy, setStatsBusy] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState('')
  const [logs, setLogs] = useState<DockerContainer>()
  const [files, setFiles] = useState<DockerComposeFile[]>([])
  const [output, setOutput] = useState<{ title: string; text: string }>()

  const load = useCallback(async () => {
    try {
      setList(await api.dockerContainers())
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
    const off = on('docker:changed', (p) => p.available && setList(p.containers))
    const t = setInterval(() => void load(), 30_000)
    return () => (off(), clearInterval(t))
  }, [load])

  useEffect(() => {
    if (!projectId) return setFiles([])
    api.dockerComposeFiles(projectId).then(setFiles, () => setFiles([]))
  }, [projectId])

  useEffect(() => {
    if (!dockerFocus || !list) return
    const c = list.find((x) => x.id === dockerFocus || x.id.startsWith(dockerFocus) || dockerFocus.startsWith(x.id))
    if (c) {
      setFilter('all')
      setQuery('')
      setCollapsed((s) => {
        const n = new Set(s)
        n.delete(c.project || '')
        return n
      })
    }
    const t = setTimeout(() => set({ dockerFocus: undefined }), 6000)
    return () => clearTimeout(t)
  }, [dockerFocus, list, set])

  const loadStats = () =>
    attempt(async () => {
      setStatsBusy(true)
      try {
        setStats(new Map((await api.dockerStats()).map((s) => [s.id, s])))
      } finally {
        setStatsBusy(false)
      }
    })

  const toAgents = async (p: Promise<{ id: string }>) => {
    const t = await p
    await refreshTerminals()
    set({ view: 'agents', focusTerminal: t.id })
  }

  const act = (c: DockerContainer, action: 'start' | 'stop' | 'restart' | 'remove' | 'pause' | 'unpause') => {
    if (action === 'remove' && !window.confirm(`Usunąć kontener ${c.name}? Dane spoza wolumenów przepadną.`)) return
    const done: Record<typeof action, string> = {
      start: 'Uruchomiono',
      stop: 'Zatrzymano',
      restart: 'Zrestartowano',
      remove: 'Usunięto',
      pause: 'Wstrzymano',
      unpause: 'Wznowiono'
    }
    void attempt(async () => {
      setBusy(c.id)
      try {
        await api.dockerAction(c.id, action)
        await load()
      } finally {
        setBusy('')
      }
    }, `${done[action]} ${c.name}.`)
  }

  const runCompose = (target: DockerComposeTarget, action: DockerComposeAction, label: string) =>
    void attempt(
      async () => {
        setBusy(`compose:${target.files?.[0] || target.project}:${action}`)
        try {
          const out = await api.dockerCompose(target, action)
          if (action === 'ps' || out.trim()) setOutput({ title: `docker compose ${label}`, text: out })
          await load()
        } finally {
          setBusy('')
        }
      },
      action === 'ps' ? undefined : `Gotowe: ${label}.`
    )

  const project = projects.find((p) => p.id === projectId)
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (list || []).filter((c) => {
      if (filter === 'running' && c.state !== 'running') return false
      if (filter === 'problems' && !isProblem(c)) return false
      return !q || `${c.name} ${c.image} ${c.project || ''} ${c.service || ''} ${c.id}`.toLowerCase().includes(q)
    })
  }, [list, filter, query])

  const groups = useMemo<Group[]>(() => {
    const map = new Map<string, Group>()
    for (const c of shown) {
      const key = c.project || ''
      let group = map.get(key)
      if (!group) {
        group = {
          key,
          project: c.project,
          list: [],
          target: c.project ? { project: c.project, files: c.configFiles, cwd: c.workingDir } : undefined
        }
        map.set(key, group)
      }
      group.list.push(c)
    }
    const inProject = (g: Group) =>
      Boolean(
        project && g.target?.cwd && (g.target.cwd === project.path || g.target.cwd.startsWith(project.path + '/'))
      )
    return [...map.values()]
      .map((g) => ({
        key: g.key,
        project: g.project,
        target: g.target,
        list: g.list.toSorted((a, b) => (a.service || a.name).localeCompare(b.service || b.name))
      }))
      .toSorted(
        (a, b) =>
          Number(inProject(b)) - Number(inProject(a)) || Number(!a.key) - Number(!b.key) || a.key.localeCompare(b.key)
      )
  }, [shown, project])

  const problems = (list || []).filter(isProblem).length
  const running = (list || []).filter((c) => c.state === 'running').length

  return (
    <div className="col" style={{ gap: 14 }}>
      <ComposeBar files={files} busy={busy} run={runCompose} />
      <div className="toolbar">
        <div className="row" style={{ width: 280 }}>
          <Search size={14} color="var(--muted)" />
          <Input
            className="grow"
            placeholder="Szukaj kontenera, obrazu, projektu"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Segmented<Filter>
          label="Filtr kontenerów"
          size="sm"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `Wszystkie (${list?.length ?? 0})` },
            { value: 'running', label: `Działające (${running})` },
            {
              value: 'problems',
              label: <span style={problems ? { color: 'var(--danger)' } : undefined}>Problemy ({problems})</span>
            }
          ]}
        />
        <span className="grow" />
        <Tooltip content="docker stats --no-stream">
          <Button variant="outline" size="sm" onPress={() => void loadStats()} isDisabled={statsBusy}>
            {statsBusy ? <Spinner /> : <Cpu />} {stats ? 'Odśwież CPU/RAM' : 'Pokaż CPU/RAM'}
          </Button>
        </Tooltip>
        <Button variant="outline" size="sm" onPress={() => void load()}>
          <RefreshCw /> Odśwież
        </Button>
      </div>
      {error && (
        <div className="card flat small" style={{ color: 'var(--danger)' }}>
          {error}
        </div>
      )}
      <div className="col" style={{ gap: 12 }} data-tour="docker-list">
        {!list && !error && (
          <div className="empty">
            <Spinner />
          </div>
        )}
        {list && !list.length && (
          <Empty
            icon={<Container />}
            title="Brak kontenerów"
            text={`Docker ${info.serverVersion || ''} działa, ale nie ma żadnych kontenerów.${files.length ? ' Uruchom projekt przyciskiem Up powyżej.' : ''}`}
          />
        )}
        {list && list.length > 0 && !shown.length && <div className="muted small">Nic nie pasuje do filtra.</div>}
        {groups.map((g) => {
          const open = !collapsed.has(g.key)
          const worst = g.list.map(tone).toSorted((a, b) => RANK[b] - RANK[a])[0]
          const up = g.list.filter((c) => c.state === 'running').length
          const target = g.target
          const toggle = () =>
            setCollapsed((s) => {
              const n = new Set(s)
              if (n.has(g.key)) n.delete(g.key)
              else n.add(g.key)
              return n
            })
          return (
            <div key={g.key || '_'} className="card" style={{ padding: 0 }}>
              <div
                className="pane-head"
                role="presentation"
                style={{ cursor: 'pointer', textTransform: 'none', letterSpacing: 0, fontSize: 13, color: 'var(--fg)' }}
                onClick={toggle}
              >
                {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <Dot t={worst} />
                {g.project ? (
                  <>
                    <Layers size={14} color="var(--muted)" /> {g.project}
                  </>
                ) : (
                  <span>Pojedyncze kontenery</span>
                )}
                <span className="tiny muted" style={{ fontWeight: 400 }}>
                  {up}/{g.list.length} działa
                </span>
                <span className="grow" />
                {target && (
                  <span className="row" role="presentation" style={{ gap: 4 }} onClick={(e) => e.stopPropagation()}>
                    {busy.startsWith(`compose:${target.files?.[0] || g.project}`) && <Spinner />}
                    <Tooltip content="docker compose up -d">
                      <Button
                        variant="ghost"
                        size="sm"
                        isDisabled={!!busy || !target.files?.length}

                        onPress={() => runCompose(target, 'up', `${g.project}: up -d`)}
                      >
                        <Play /> Up
                      </Button>
                    </Tooltip>
                    <Button
                      variant="ghost"
                      size="sm"
                      isDisabled={!!busy}
                      onPress={() => runCompose(target, 'restart', `${g.project}: restart`)}
                    >
                      <RotateCw /> Restart
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      isDisabled={!!busy}
                      onPress={() => runCompose(target, 'stop', `${g.project}: stop`)}
                    >
                      <Square /> Stop
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      isDisabled={!!busy}
                      onPress={() =>
                        window.confirm(
                          `docker compose down dla ${g.project}? Kontenery zostaną usunięte, wolumeny zostaną.`
                        ) && runCompose(target, 'down', `${g.project}: down`)
                      }
                    >
                      Down
                    </Button>
                  </span>
                )}
              </div>
              {open &&
                g.list.map((c) => (
                  <ContainerRow
                    key={c.id}
                    c={c}
                    stats={stats?.get(c.id)}
                    focused={Boolean(
                      dockerFocus &&
                      (c.id === dockerFocus || c.id.startsWith(dockerFocus) || dockerFocus.startsWith(c.id))
                    )}
                    busy={busy === c.id}
                    act={act}
                    openLogs={setLogs}
                    openTerm={(x, mode) => void attempt(() => toAgents(api.dockerTerminal(x.id, mode, projectId)))}
                    fix={(x) =>
                      void attempt(() => toAgents(api.dockerFix(x.id, { projectId })), `Wysłano ${x.name} do agenta.`)
                    }
                    openPort={(url) => set({ view: 'browser', browserOpen: url })}
                  />
                ))}
            </div>
          )
        })}
      </div>
      {logs && (
        <LogsModal
          c={logs}
          onClose={() => setLogs(undefined)}
          onFollow={() => (
            setLogs(undefined),
            void attempt(() => toAgents(api.dockerTerminal(logs.id, 'logs', projectId)))
          )}
        />
      )}
      {output && (
        <Modal wide title={output.title} onClose={() => setOutput(undefined)}>
          <pre
            className="mono"
            style={{ maxHeight: '60vh', overflow: 'auto', whiteSpace: 'pre-wrap', margin: 0, fontSize: 11.5 }}
          >
            {output.text.trim() || '(brak wyjścia)'}
          </pre>
        </Modal>
      )}
    </div>
  )
}

function ImagesTab() {
  const [images, setImages] = useState<DockerImage[]>()
  const [busy, setBusy] = useState(false)
  const load = () =>
    api.dockerImages().then(setImages, (e: Error) => (useApp.getState().toast('error', e.message), setImages([])))
  useEffect(() => void load(), [])
  const prune = (all: boolean) => {
    const text = all
      ? 'Usunąć wszystkie obrazy nieużywane przez żaden kontener (docker image prune -a)? Trzeba będzie je pobrać ponownie.'
      : 'Usunąć wiszące obrazy bez tagu (docker image prune)?'
    if (!window.confirm(text)) return
    void attempt(async () => {
      setBusy(true)
      try {
        const out = await api.dockerImagesPrune(all)
        useApp.getState().toast('ok', out.split('\n').pop() || 'Wyczyszczono obrazy.')
        await load()
      } finally {
        setBusy(false)
      }
    })
  }
  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="pane-head">
        Obrazy ({images?.length ?? '…'})
        <span className="grow" />
        {busy && <Spinner />}
        <Button variant="outline" size="sm" isDisabled={busy} onPress={() => prune(false)}>
          <Trash2 /> Usuń wiszące
        </Button>
        <Button variant="danger" size="sm" isDisabled={busy} onPress={() => prune(true)}>
          <Trash2 /> Usuń nieużywane
        </Button>
      </div>
      {!images && (
        <div className="empty">
          <Spinner />
        </div>
      )}
      {images?.map((i) => (
        <div key={`${i.id}:${i.repository}:${i.tag}`} className="plugin-row">
          <HardDrive size={16} color="var(--muted)" />
          <div className="grow">
            <div className="ellipsis">
              <strong>{i.repository}</strong>
              <span className="muted">:{i.tag}</span>
            </div>
            <div className="tiny muted">
              {i.id.replace(/^sha256:/, '').slice(0, 12)} · {i.createdSince}
            </div>
          </div>
          <span className="badge">{i.size}</span>
        </div>
      ))}
    </div>
  )
}

function VolumesTab() {
  const [volumes, setVolumes] = useState<DockerVolume[]>()
  useEffect(
    () =>
      void api
        .dockerVolumes()
        .then(setVolumes, (e: Error) => (useApp.getState().toast('error', e.message), setVolumes([]))),
    []
  )
  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="pane-head">Wolumeny ({volumes?.length ?? '…'})</div>
      {!volumes && (
        <div className="empty">
          <Spinner />
        </div>
      )}
      {volumes && !volumes.length && (
        <div className="muted small" style={{ padding: 14 }}>
          Brak wolumenów.
        </div>
      )}
      {volumes?.map((v) => (
        <div key={v.name} className="plugin-row">
          <HardDrive size={16} color="var(--muted)" />
          <div className="grow">
            <code className="small ellipsis">{v.name}</code>
            {v.mountpoint && <div className="tiny muted ellipsis">{v.mountpoint}</div>}
          </div>
          <span className="badge">{v.driver}</span>
        </div>
      ))}
    </div>
  )
}

function AlertsTab({ alerts, onClear }: { alerts: DockerAlert[]; onClear: () => void }) {
  const set = useApp((s) => s.set)
  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="pane-head">
        Ostatnie alerty ({alerts.length})
        <span className="grow" />
        <Button variant="outline" size="sm" isDisabled={!alerts.length} onPress={onClear}>
          <Trash2 /> Wyczyść
        </Button>
      </div>
      {!alerts.length && (
        <div className="muted small" style={{ padding: 14 }}>
          Brak alertów. Skribly zgłasza awarie, brak pamięci (OOM), nieudane health checki i pętle restartów — także
          powiadomieniem systemowym.
        </div>
      )}
      {alerts.map((a) => (
        <div
          key={a.id}
          className="plugin-row"
          role="presentation"
          style={{ cursor: 'pointer' }}
          onClick={() => set({ dockerFocus: a.containerId })}
        >
          <AlertTriangle size={16} color={a.kind === 'unhealthy' ? 'var(--warn)' : 'var(--danger)'} />
          <div className="grow">
            <div>{a.message}</div>
            <div className="tiny muted">
              {a.project ? `${a.project} · ` : ''}
              {ago(a.at)}
            </div>
          </div>
          <span className={`badge ${a.kind === 'unhealthy' ? 'warn' : 'danger'}`}>{ALERT_LABEL[a.kind]}</span>
        </div>
      ))}
    </div>
  )
}

function ContextPicker({ info, onChange }: { info: DockerInfo; onChange: () => void }) {
  const { settings, saveSettings } = useApp()
  const [contexts, setContexts] = useState<DockerContext[]>([])
  useEffect(() => void api.dockerContexts().then(setContexts, () => setContexts([])), [info.path])
  if (!settings || contexts.length < 2 || settings.docker?.host) return null
  const current = contexts.find((c) => c.current)?.name || ''
  return (
    <span title="Kontekst Dockera (docker context ls)">
      <Choice
        label="Kontekst Dockera"
        value={current || undefined}
        onChange={(value) =>
          void attempt(
            async () => (await saveSettings({ docker: { ...settings.docker, context: value } }), onChange()),
            `Kontekst: ${value}`
          )
        }
        options={contexts.map((c) => ({ value: c.name, label: c.name, description: c.endpoint }))}
      />
    </span>
  )
}

export default function Docker() {
  const { dockerFocus, settings, setView } = useApp()
  const [tab, setTab] = useState<Tab>('containers')
  const [info, setInfo] = useState<DockerInfo>()
  const [alerts, setAlerts] = useState<DockerAlert[]>([])

  const check = useCallback(
    () =>
      api
        .dockerInfo()
        .then(setInfo, (e: Error) => setInfo({ installed: false, running: false, engines: [], error: e.message })),
    []
  )
  useEffect(() => {
    void check()
    void api.dockerAlerts().then(setAlerts)
    const offs = [
      on('docker:alert', (a) => setAlerts((l) => [a, ...l.filter((x) => x.id !== a.id)].slice(0, 50))),
      on('docker:changed', (p) => setInfo((i) => (i && i.running !== p.available ? (void check(), i) : i)))
    ]
    const t = setInterval(() => {
      setInfo((i) => {
        if (i && !i.running) void check()
        return i
      })
    }, 8000)
    return () => (offs.forEach((o) => o()), clearInterval(t))
  }, [check])

  useEffect(() => {
    if (dockerFocus) setTab('containers')
  }, [dockerFocus])

  const disabled = settings?.docker?.enabled === false
  return (
    <div className="view">
      <div className="view-head">
        <div className="titles">
          <h1>Docker</h1>
          <p>
            Kontenery pogrupowane według projektów compose, logi i powłoka w panelach Skribly, a w tle strażnik, który
            powiadamia o awariach, braku pamięci, nieudanych health checkach i pętlach restartów.
          </p>
        </div>
        <div className="toolbar">
          {info?.running && (
            <span className="badge ok" title={info.path}>
              Docker {info.serverVersion}
              {info.os ? ` · ${info.os}` : ''}
            </span>
          )}
          {info?.installed && <ContextPicker info={info} onChange={() => void check()} />}
          <Segmented<Tab>
            label="Widok Dockera"
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              {
                value: 'containers',
                label: (
                  <>
                    <Container /> Kontenery
                  </>
                )
              },
              {
                value: 'images',
                label: (
                  <>
                    <Layers /> Obrazy
                  </>
                )
              },
              {
                value: 'volumes',
                label: (
                  <>
                    <HardDrive /> Wolumeny
                  </>
                )
              },
              {
                value: 'alerts',
                label: (
                  <>
                    <Bell /> Alerty{alerts.length ? ` (${alerts.length})` : ''}
                  </>
                )
              }
            ]}
          />
        </div>
      </div>
      {disabled && (
        <div className="card flat small row" style={{ marginBottom: 14 }}>
          <span className="grow">Monitorowanie Dockera jest wyłączone — powiadomienia o awariach nie przychodzą.</span>
          <Button variant="outline" size="sm" onPress={() => setView('settings')}>
            Ustawienia
          </Button>
        </div>
      )}
      {!info ? (
        <div className="empty">
          <Spinner />
        </div>
      ) : tab === 'alerts' ? (
        <AlertsTab
          alerts={alerts}
          onClear={() => void attempt(async () => (await api.dockerAlertsClear(), setAlerts([])))}
        />
      ) : !info.running ? (
        <Banner info={info} onRetry={() => void check()} />
      ) : tab === 'containers' ? (
        <ContainersTab info={info} />
      ) : tab === 'images' ? (
        <ImagesTab />
      ) : (
        <VolumesTab />
      )}
    </div>
  )
}
