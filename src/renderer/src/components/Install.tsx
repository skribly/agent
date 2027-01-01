/*
 * This module manages agent and tool installation jobs from the renderer.
 * It starts terminal based installers, tracks progress, and exposes install controls.
 *
 * Install and login by button: Skribly runs the right command in its own terminal (progress is visible and a
 * password can be typed), detects agents again at the end and shows the result. The raw command is only in
 * the details. Login uses the job name login:<tool>. The end of an install arrives as an event from the main
 * process. The progress bar shows elapsed time and the last output line, so it is clear something happens
 * even when the installer is silent. One click is enough: a missing prerequisite is installed first and the work goes on
 * to the tool (only Homebrew waits for a click), and a new agent goes straight on to its sign-in when the main process
 * says it is needed. A sign-in that runs inside the agent's own screen ends with the Done button. The install dialog is mounted once in App. When a newer version of an agent's
 * CLI is known, CliUpdateButton confirms and runs that agent's update command in the same kind of terminal. An update the
 * app made by itself (autoUpdateAgents) is announced here.
 */
import { CheckCircle2, Download, ExternalLink, LogIn, XCircle } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import type { AgentId, InstallPlan, InstallStart } from '@shared/types'
import type { AgentCliUpdate } from '@shared/cli-update'
import { api, on } from '../lib/api'
import { useApp } from '../store/app'
import { tr } from '../i18n/current'
import { TerminalView } from './TerminalView'
import { Modal, Spinner } from './ui'
import { Button } from '@skribly/ui/actions'
import { Tooltip } from '@skribly/ui/overlays'

const NAMES: Record<string, string> = {
  node: 'Node.js',
  python: 'Python',
  brew: 'Homebrew',
  gh: 'GitHub CLI',
  glab: 'GitLab CLI',
  cursor: 'Cursor Agent',
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini CLI',
  grok: 'Grok Build',
  antigravity: 'Antigravity CLI',
  docker: 'Docker',
  git: 'Git'
}

interface Job {
  tool: string
  start?: InstallStart
  state: 'starting' | 'running' | 'ok' | 'failed' | 'needs' | 'url'
  code?: number
  missing?: boolean
  error?: string
  before?: string
  proceed?: () => void
  retry?: () => void
}

interface Chain {
  tried: readonly string[]
  before?: string
  proceed?: () => void
}

const useInstall = create<{
  job?: Job
  minimized: boolean
  set: (p: Partial<{ job?: Job; minimized: boolean }>) => void
}>((set) => ({ minimized: false, set: (p) => set(p) }))

export async function runInstall(
  tool: string,
  onDone?: (ok: boolean) => void,
  confirmed?: string,
  chain: Chain = { tried: [] }
): Promise<void> {
  const { set } = useInstall.getState()
  const base = {
    tool,
    before: chain.before,
    proceed: chain.proceed,
    retry: () => void runInstall(tool, onDone, confirmed, chain)
  }
  set({ job: { ...base, state: 'starting' }, minimized: false })
  callbacks.set(tool, onDone)
  try {
    const start = await api.installTool(tool, confirmed)
    if (start.kind === 'url') {
      set({ job: { ...base, start, state: 'url' } })
      if (start.plan.url) void api.openExternal(start.plan.url)
      return
    }
    if (start.kind === 'terminal') {
      set({ job: { ...base, start, state: 'running' } })
      return
    }
    const first = start.prerequisite
    const tried = [...chain.tried, first]
    const proceed = () =>
      void runInstall(first, undefined, undefined, {
        tried,
        before: start.plan.name,
        proceed: () => void runInstall(tool, onDone, confirmed, { ...chain, tried })
      })
    if (first === 'brew' || chain.tried.includes(first)) set({ job: { ...base, start, state: 'needs', proceed } })
    else proceed()
  } catch (e) {
    set({ job: { ...base, state: 'failed', error: (e as Error).message } })
  }
}
const callbacks = new Map<string, ((ok: boolean) => void) | undefined>()
const ended = new Set<string>()

function endJob(job: Job, done: boolean): void {
  if (job.start?.kind === 'terminal') {
    if (job.state === 'running') {
      ended.add(job.start.terminalId)
      if (done) callbacks.get(job.tool)?.(true)
      callbacks.delete(job.tool)
    }
    void api.termKill(job.start.terminalId).catch(() => undefined)
  }
  useInstall.getState().set({ job: undefined })
  if (done) void useApp.getState().refreshAgents(true)
}

on('install:done', ({ id, terminalId, ok, code, missing, next }) => {
  if (ended.delete(terminalId)) return
  const { job, set } = useInstall.getState()
  const current = job?.start?.kind === 'terminal' && job.start.terminalId === terminalId
  if (current) set({ job: { ...job, state: ok ? 'ok' : 'failed', code, missing } })
  const app = useApp.getState()
  void app.refreshAgents(true)
  const name = job?.start?.plan.name || NAMES[id] || id
  const login = id.startsWith('login:')
  app.toast(
    ok ? 'ok' : 'error',
    ok
      ? login
        ? `${name}: gotowe.`
        : `Zainstalowano: ${name}.`
      : missing
        ? `${name}: instalator skończył, ale programu nie widać. Szczegóły w oknie instalacji.`
        : `${name}: polecenie zakończyło się kodem ${code}. Szczegóły w oknie instalacji.`
  )
  if (!ok) set({ minimized: false })
  callbacks.get(id)?.(ok)
  callbacks.delete(id)
  if (!ok || !current) return
  const proceed = job.proceed ?? (next ? () => void runInstall(next) : undefined)
  if (!proceed) return
  void api.termKill(terminalId).catch(() => undefined)
  proceed()
})

on('agent-cli:updated', ({ name, ok, version }) => {
  const app = useApp.getState()
  void app.refreshAgents()
  if (ok) app.toast('ok', `Zaktualizowano CLI: ${name} ${version}`)
  else app.toast('info', `CLI nie zaktualizowało się samo: ${name}. Użyj przycisku w Ustawieniach → Agenci.`)
})

export function InstallDetails({ tool, command }: { tool: string; command?: string }) {
  const [plan, setPlan] = useState<InstallPlan>()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (open && !command && !plan)
      void api
        .installPlan(tool)
        .then(setPlan)
        .catch(() => undefined)
  }, [open, command, plan, tool])
  const cmd = command || plan?.command
  return (
    <details className="install-details" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Szczegóły</summary>
      {cmd ? (
        <code className="output-box">{cmd}</code>
      ) : open && !plan ? (
        <Spinner />
      ) : (
        <span className="tiny muted">Instalacja przez stronę producenta.</span>
      )}
    </details>
  )
}

export function InstallButton({
  tool,
  label,
  primary = true,
  small,
  icon,
  onDone
}: {
  tool: string
  label?: ReactNode
  primary?: boolean
  small?: boolean
  icon?: ReactNode
  onDone?: (ok: boolean) => void
}) {
  const job = useInstall((s) => s.job)
  const busy = job?.tool === tool && (job.state === 'starting' || job.state === 'running')
  const login = tool.startsWith('login:')
  return (
    <Tooltip
      content={
        login
          ? 'Otworzy logowanie w terminalu Skribly'
          : 'Skribly zainstaluje to za Ciebie — postęp zobaczysz w okienku'
      }
    >
      <Button
        variant={primary ? 'primary' : 'outline'}
        size={small ? 'sm' : 'md'}
        isDisabled={busy}
        onPress={() => void runInstall(tool, onDone)}
      >
        {busy ? <Spinner /> : icon || (login ? <LogIn /> : <Download />)}{' '}
        {busy ? (login ? 'Logowanie…' : 'Instaluję…') : label || (login ? 'Zaloguj' : 'Zainstaluj')}
      </Button>
    </Tooltip>
  )
}

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
const ANSI = new RegExp(`${ESC}\\[[0-?]*[ -/]*[@-~]|${ESC}\\][^${BEL}]*${BEL}|\\r`, 'g')

function Progress({ terminalId, running }: { terminalId?: string; running: boolean }) {
  const [since] = useState(() => Date.now())
  const [now, setNow] = useState(() => Date.now())
  const [line, setLine] = useState('')
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [running])
  useEffect(() => {
    if (!terminalId || !running) return
    const off = on('term:data', (p) => {
      if (p.id !== terminalId) return
      const clean = p.data
        .replace(ANSI, '')
        .split('\n')
        .map((l) => l.trim())
        .findLast(Boolean)
      if (clean) setLine(clean.slice(0, 140))
    })
    return off
  }, [terminalId, running])
  const secs = Math.floor((now - since) / 1000)
  if (!running) return null
  return (
    <output className="install-progress" aria-live="polite">
      <div className="install-bar">
        <span />
      </div>
      <div className="row small muted" style={{ gap: 8 }}>
        <span className="grow ellipsis" style={{ fontFamily: 'var(--mono)' }}>
          {line || 'Uruchamiam instalator…'}
        </span>
        <span>
          {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
        </span>
      </div>
    </output>
  )
}

export function InstallHost() {
  const { job, minimized, set } = useInstall()
  if (!job || minimized) {
    if (job && minimized && (job.state === 'running' || job.state === 'starting'))
      return (
        <button className="install-chip" onClick={() => set({ minimized: false })} title="Pokaż postęp instalacji">
          <Spinner /> {job.start?.plan.name || NAMES[job.tool] || job.tool}…
        </button>
      )
    return null
  }
  const plan = job.start?.plan
  const name = plan?.name || NAMES[job.tool] || job.tool
  const login = job.tool.startsWith('login:')
  const close = () => endJob(job, false)
  const url = plan?.url
  const prereq = job.start?.kind === 'needs' ? job.start.prerequisite : undefined
  return (
    <Modal
      wide
      title={login ? name : tr(`Instalacja: ${name}`)}
      onClose={job.state === 'running' ? () => set({ minimized: true }) : close}
      footer={
        <>
          {url && (
            <Button variant="ghost" style={{ marginInlineEnd: 'auto' }} onPress={() => void api.openExternal(url)}>
              <ExternalLink /> Strona producenta
            </Button>
          )}
          {job.state === 'running' && (
            <Button variant="outline" onPress={() => set({ minimized: true })}>
              Zwiń do tła
            </Button>
          )}
          {job.state === 'failed' && (
            <Button variant="outline" onPress={() => job.retry?.()}>
              Spróbuj ponownie
            </Button>
          )}
          <Button variant={job.state === 'running' ? 'outline' : 'primary'} onPress={close}>
            {job.state === 'running' ? 'Przerwij i zamknij' : 'Zamknij'}
          </Button>
          {job.state === 'running' && plan?.stays && <Button onPress={() => endJob(job, true)}>{tr('Gotowe')}</Button>}
        </>
      }
    >
      <div className="col" style={{ gap: 12 }}>
        <div className="row" style={{ gap: 8 }}>
          {job.state === 'starting' || job.state === 'running' ? (
            <Spinner />
          ) : job.state === 'ok' ? (
            <CheckCircle2 color="var(--ok)" />
          ) : job.state === 'failed' ? (
            <XCircle color="var(--danger)" />
          ) : (
            <Download color="var(--accent)" />
          )}
          <span className="grow">
            {job.state === 'starting' && 'Przygotowuję…'}
            {job.state === 'running' &&
              (plan?.stays
                ? 'Zaloguj się w terminalu poniżej (zwykle otwiera się przeglądarka), a potem kliknij „Gotowe”.'
                : job.before && !plan?.interactive
                  ? `Najpierw instaluję ${name}, potem samo ruszy: ${job.before}.`
                  : plan?.interactive || login
                    ? 'Trwa — jeśli terminal o coś pyta (hasło, logowanie w przeglądarce), odpowiedz w nim poniżej.'
                    : 'Instaluję… możesz zwinąć to okno, powiadomię Cię o końcu.')}
            {job.state === 'ok' && (login ? 'Gotowe.' : tr(`${name} zainstalowany. Agenci zostali wykryci ponownie.`))}
            {job.state === 'failed' &&
              (job.error ||
                (job.missing
                  ? 'Instalator skończył pracę, ale programu nie ma ani w PATH, ani w znanych folderach. Log jest poniżej.'
                  : `Polecenie zakończyło się kodem ${job.code}. Log jest poniżej.`))}
            {job.state === 'url' &&
              `${name} instaluje się instalatorem producenta — otworzyłem stronę pobierania. Po instalacji wróć i kliknij „Wykryj ponownie”.`}
            {job.state === 'needs' &&
              `Najpierw potrzebny jest ${NAMES[prereq ?? ''] || prereq}. Zainstaluj go, potem wróć do ${name}.`}
          </span>
        </div>
        {job.state === 'needs' && prereq && (
          <div className="row">
            <Button onPress={() => job.proceed?.()}>
              <Download /> {tr(`Zainstaluj ${NAMES[prereq] || prereq}`)}
            </Button>
          </div>
        )}
        <Progress
          key={job.tool}
          terminalId={job.start?.kind === 'terminal' ? job.start.terminalId : undefined}
          running={job.state === 'starting' || job.state === 'running'}
        />
        {job.start?.kind === 'terminal' && (
          <div className="install-term">
            <TerminalView id={job.start.terminalId} />
          </div>
        )}
        {plan?.command && <InstallDetails tool={job.tool} command={plan.command} />}
      </div>
    </Modal>
  )
}

export function useCliUpdates(): Partial<Record<AgentId, AgentCliUpdate>> {
  const agents = useApp((s) => s.agents)
  const networkOff = useApp((s) => s.settings?.networkOff)
  const [updates, setUpdates] = useState<Partial<Record<AgentId, AgentCliUpdate>>>({})
  const [seen, setSeen] = useState('')
  const key = `${networkOff ? 'off' : 'on'}:${agents.map((a) => `${a.id}:${a.installed}:${a.version ?? ''}`).join(',')}`
  if (seen !== key) {
    setSeen(key)
    if (networkOff) setUpdates({})
    else
      void (async () => {
        try {
          setUpdates(await api.agentCliUpdates())
        } catch {
          setUpdates({})
        }
      })()
  }
  return networkOff ? {} : updates
}

export function CliUpdateButton({ id, name, update }: { id: AgentId; name: string; update: AgentCliUpdate }) {
  const [ask, setAsk] = useState(false)
  return (
    <>
      <span className="badge warn">{tr(`dostępna ${update.latest}`)}</span>
      <Button variant="outline" size="sm" onPress={() => setAsk(true)}>
        {tr('Aktualizuj')}
      </Button>
      {ask && (
        <Modal
          title={tr(`Aktualizować ${name}?`)}
          onClose={() => setAsk(false)}
          footer={
            <>
              <Button variant="outline" onPress={() => setAsk(false)}>
                {tr('Anuluj')}
              </Button>
              <Button
                onPress={() => {
                  setAsk(false)
                  void runInstall(`update:${id}`)
                }}
              >
                {tr('Aktualizuj')}
              </Button>
            </>
          }
        >
          <p>{tr(`Jest nowsza wersja ${update.latest} (teraz ${update.current}). Uruchomi to w terminalu:`)}</p>
          <pre className="install-cmd">
            <code>{update.command}</code>
          </pre>
        </Modal>
      )}
    </>
  )
}
